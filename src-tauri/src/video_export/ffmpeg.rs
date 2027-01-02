use std::{
    collections::HashSet,
    fs::OpenOptions,
    io::{Read, Write},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{mpsc, Arc, Mutex},
    thread,
};

use serde::Serialize;
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, State,
};

use crate::{
    system::fs_utils::paths_refer_to_same_entry,
    video_export::{
        decode_hex_utf8,
        file::{
            cancel_video_export_file_inner, normalized_export_key, prepare_video_export_path_inner,
            validate_video_export_path, validate_video_export_path_for_container,
        },
        header_str, parse_json_byte_array, VideoExportRuntime,
    },
};

const MAX_FFMPEG_STDERR_BYTES: usize = 8192;
const FFMPEG_WRITER_QUEUE_CAPACITY: usize = 4;
const MAX_FFMPEG_REPEAT_COUNT: u32 = 10_000;

enum FfmpegWriterCommand {
    WriteFrame(Vec<u8>),
    RepeatLastFrame(u32),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FfmpegEncoderCheckResult {
    pub(crate) available: bool,
    pub(crate) ffmpeg_found: bool,
    pub(crate) video_encoder: Option<String>,
    pub(crate) audio_encoder: Option<String>,
    pub(crate) reason: Option<String>,
}

pub(crate) struct FfmpegSession {
    writer_tx: Mutex<Option<mpsc::SyncSender<FfmpegWriterCommand>>>,
    writer_thread: Mutex<Option<thread::JoinHandle<()>>>,
    writer_error: Arc<Mutex<Option<String>>>,
    child: Mutex<Option<Child>>,
    stderr_tail: Arc<Mutex<String>>,
    stderr_thread: Mutex<Option<thread::JoinHandle<()>>>,
    expected_rgba_frame_bytes: Option<usize>,
}

impl FfmpegSession {
    fn last_writer_error(&self) -> Option<String> {
        self.writer_error
            .lock()
            .ok()
            .and_then(|guard| guard.clone())
    }

    pub(crate) fn terminate(&self) {
        // Kill the child first so any blocked stdin.write_all wakes with BrokenPipe,
        // allowing the writer thread to exit and unblock any queued sender.
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        if let Ok(mut guard) = self.writer_tx.lock() {
            guard.take();
        }
        if let Ok(mut guard) = self.writer_thread.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
        if let Ok(mut guard) = self.stderr_thread.lock() {
            if let Some(handle) = guard.take() {
                let _ = handle.join();
            }
        }
    }
}

fn run_ffmpeg_writer_loop<W: Write>(
    mut stdin: W,
    rx: mpsc::Receiver<FfmpegWriterCommand>,
    flip_y_row_bytes: Option<usize>,
    writer_error: Arc<Mutex<Option<String>>>,
) {
    let mut last_frame: Vec<u8> = Vec::new();
    while let Ok(command) = rx.recv() {
        let write_result = match command {
            FfmpegWriterCommand::WriteFrame(bytes) => {
                if let Some(row_bytes) = flip_y_row_bytes {
                    flip_rgba_rows(&bytes, row_bytes, &mut last_frame);
                    stdin
                        .write_all(&last_frame)
                        .map_err(|error| format!("向 FFmpeg 写入视频帧失败: {error}"))
                } else {
                    let result = stdin
                        .write_all(&bytes)
                        .map_err(|error| format!("向 FFmpeg 写入视频帧失败: {error}"));
                    if result.is_ok() {
                        last_frame = bytes;
                    }
                    result
                }
            }
            FfmpegWriterCommand::RepeatLastFrame(count) => {
                if last_frame.is_empty() {
                    Err("FFmpeg 帧复用失败：尚无已写入的上一帧".to_string())
                } else {
                    let mut result = Ok(());
                    for _ in 0..count {
                        if let Err(error) = stdin.write_all(&last_frame) {
                            result = Err(format!("向 FFmpeg 写入复用视频帧失败: {error}"));
                            break;
                        }
                    }
                    result
                }
            }
        };

        if let Err(message) = write_result {
            if let Ok(mut guard) = writer_error.lock() {
                if guard.is_none() {
                    *guard = Some(message);
                }
            }
            break;
        }
    }
}

fn ffmpeg_command(app: &AppHandle) -> Command {
    let executable_name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    if let Ok(resource_dir) = app.path().resource_dir() {
        for relative_path in [
            PathBuf::from(executable_name),
            PathBuf::from("ffmpeg").join(executable_name),
            PathBuf::from("binaries").join(executable_name),
        ] {
            let candidate = resource_dir.join(relative_path);
            if candidate.is_file() {
                return command_without_console(candidate);
            }
        }
    }

    command_without_console("ffmpeg")
}

fn command_without_console(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[cfg(windows)]
    let mut command = Command::new(program);
    #[cfg(not(windows))]
    let command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

fn parse_ffmpeg_encoder_names(stdout: &str, stderr: &str) -> HashSet<String> {
    let mut encoders = HashSet::new();
    for line in stdout.lines().chain(stderr.lines()) {
        let trimmed = line.trim();
        let mut parts = trimmed.split_whitespace();
        let Some(flags) = parts.next() else {
            continue;
        };
        if flags.len() != 6 {
            continue;
        }
        if !matches!(flags.as_bytes()[0], b'V' | b'A' | b'S') {
            continue;
        }
        if let Some(name) = parts.next() {
            encoders.insert(name.to_string());
        }
    }
    encoders
}

fn query_ffmpeg_encoders(app: &AppHandle) -> Option<HashSet<String>> {
    let output = ffmpeg_command(app)
        .args(["-hide_banner", "-encoders"])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Some(parse_ffmpeg_encoder_names(&stdout, &stderr))
}

fn validate_container_and_codec<'a>(
    container: Option<&'a str>,
    codec: Option<&'a str>,
) -> Result<(&'static str, &'static str), String> {
    let normalized_container = match container
        .map(str::trim)
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        None | Some("") | Some("mp4") => "mp4",
        Some("webm") => "webm",
        Some("mkv") => "mkv",
        Some("mov") => "mov",
        Some(other) => return Err(format!("不支持的视频封装格式: {other}")),
    };

    let normalized_codec = match codec
        .map(str::trim)
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        None | Some("") => match normalized_container {
            "webm" => "vp9",
            _ => "avc",
        },
        Some("avc") | Some("h264") => "avc",
        Some("hevc") | Some("h265") => "hevc",
        Some("vp9") => "vp9",
        Some("av1") => "av1",
        Some("vp8") => "vp8",
        Some("prores") => "prores",
        Some(other) => return Err(format!("不支持的视频编码格式: {other}")),
    };

    let compatible = match normalized_container {
        "mp4" => matches!(normalized_codec, "avc" | "hevc" | "vp9" | "av1"),
        "webm" => matches!(normalized_codec, "vp9" | "av1" | "vp8"),
        "mkv" => matches!(
            normalized_codec,
            "avc" | "hevc" | "vp9" | "av1" | "vp8" | "prores"
        ),
        "mov" => matches!(normalized_codec, "avc" | "hevc" | "prores"),
        _ => false,
    };

    if !compatible {
        return Err(format!(
            "封装格式 {} 不支持视频编码 {}",
            normalized_container.to_uppercase(),
            codec_display_name(normalized_codec)
        ));
    }

    Ok((normalized_container, normalized_codec))
}

fn codec_display_name(codec: &str) -> &'static str {
    match codec {
        "avc" => "H.264 (AVC)",
        "hevc" => "H.265 (HEVC)",
        "vp9" => "VP9",
        "av1" => "AV1",
        "vp8" => "VP8",
        "prores" => "Apple ProRes",
        _ => "未知编码",
    }
}

fn resolve_software_video_encoder(
    encoders: &HashSet<String>,
    codec: &str,
) -> Option<&'static str> {
    let candidates: &[&'static str] = match codec {
        "avc" => &["libx264"],
        "hevc" => &["libx265"],
        "vp9" => &["libvpx-vp9"],
        "vp8" => &["libvpx"],
        "av1" => &["libsvtav1", "libaom-av1"],
        "prores" => &["prores_ks", "prores_aw", "prores"],
        _ => return None,
    };
    candidates
        .iter()
        .copied()
        .find(|candidate| encoders.contains(*candidate))
}

fn resolve_audio_encoder(
    encoders: &HashSet<String>,
    container: &str,
) -> Option<&'static str> {
    let candidates: &[&'static str] = match container {
        "webm" => &["libopus", "libvorbis"],
        "mkv" => &["aac", "libopus", "libvorbis"],
        "mp4" | "mov" => &["aac"],
        _ => return None,
    };
    candidates
        .iter()
        .copied()
        .find(|candidate| encoders.contains(*candidate))
}

fn evaluate_ffmpeg_capabilities(
    encoders_opt: Option<&HashSet<String>>,
    container: Option<&str>,
    codec: Option<&str>,
    has_audio: bool,
) -> FfmpegEncoderCheckResult {
    let (container, codec) = match validate_container_and_codec(container, codec) {
        Ok(pair) => pair,
        Err(reason) => {
            return FfmpegEncoderCheckResult {
                available: false,
                ffmpeg_found: encoders_opt.is_some(),
                video_encoder: None,
                audio_encoder: None,
                reason: Some(reason),
            };
        }
    };

    let Some(encoders) = encoders_opt else {
        return FfmpegEncoderCheckResult {
            available: false,
            ffmpeg_found: false,
            video_encoder: None,
            audio_encoder: None,
            reason: Some("未检测到可用的 FFmpeg 程序，请确保已安装 FFmpeg 并将其加入系统 PATH。".to_string()),
        };
    };

    let Some(video_encoder) = resolve_software_video_encoder(encoders, codec) else {
        return FfmpegEncoderCheckResult {
            available: false,
            ffmpeg_found: true,
            video_encoder: None,
            audio_encoder: None,
            reason: Some(format!(
                "当前 FFmpeg 缺少 {} 所需的软件编码器。",
                codec_display_name(codec)
            )),
        };
    };

    let audio_encoder = if has_audio {
        match resolve_audio_encoder(encoders, container) {
            Some(enc) => Some(enc.to_string()),
            None => {
                let required = if container == "webm" {
                    "Opus / Vorbis"
                } else {
                    "AAC"
                };
                return FfmpegEncoderCheckResult {
                    available: false,
                    ffmpeg_found: true,
                    video_encoder: Some(video_encoder.to_string()),
                    audio_encoder: None,
                    reason: Some(format!(
                        "当前 FFmpeg 缺少 {required} 音频编码器，无法为 {} 封装源视频音轨。",
                        container.to_uppercase()
                    )),
                };
            }
        }
    } else {
        None
    };

    FfmpegEncoderCheckResult {
        available: true,
        ffmpeg_found: true,
        video_encoder: Some(video_encoder.to_string()),
        audio_encoder,
        reason: None,
    }
}

fn build_video_codec_args(
    video_encoder: &str,
    container: &str,
    quality: &str,
    width: u32,
    height: u32,
) -> Result<Vec<String>, String> {
    let mut args = vec!["-c:v".to_string(), video_encoder.to_string()];

    match video_encoder {
        "libx264" => {
            let crf = match quality {
                "low" => "32",
                "high" => "20",
                "very-high" => "16",
                "near-lossless" => "0",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-preset".to_string(),
                "fast".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
        }
        "libx265" => {
            let crf = match quality {
                "low" => "34",
                "high" => "22",
                "very-high" => "18",
                "near-lossless" => "8",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-preset".to_string(),
                "fast".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
            if matches!(container, "mp4" | "mov") {
                args.extend(["-tag:v".to_string(), "hvc1".to_string()]);
            }
        }
        "libvpx-vp9" => {
            let crf = match quality {
                "low" => "40",
                "high" => "28",
                "very-high" => "20",
                "near-lossless" => "10",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-b:v".to_string(),
                "0".to_string(),
                "-deadline".to_string(),
                "good".to_string(),
                "-cpu-used".to_string(),
                "4".to_string(),
                "-row-mt".to_string(),
                "1".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
        }
        "libvpx" => {
            let pixel_scale = ((width as f64) * (height as f64) / (1920.0 * 1080.0))
                .powf(0.85)
                .clamp(0.25, 8.0);
            let (crf, base_kbps) = match quality {
                "low" => ("36", 2_500.0),
                "high" => ("18", 10_000.0),
                "very-high" => ("10", 24_000.0),
                "near-lossless" => ("4", 60_000.0),
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            let max_kbps = ((base_kbps * pixel_scale).round() as u64).clamp(500, 200_000);
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-b:v".to_string(),
                format!("{max_kbps}k"),
                "-deadline".to_string(),
                "good".to_string(),
                "-cpu-used".to_string(),
                "4".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
        }
        "libsvtav1" => {
            let crf = match quality {
                "low" => "42",
                "high" => "30",
                "very-high" => "22",
                "near-lossless" => "12",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-preset".to_string(),
                "8".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
        }
        "libaom-av1" => {
            let crf = match quality {
                "low" => "42",
                "high" => "30",
                "very-high" => "22",
                "near-lossless" => "12",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend([
                "-crf".to_string(),
                crf.to_string(),
                "-b:v".to_string(),
                "0".to_string(),
                "-cpu-used".to_string(),
                "6".to_string(),
                "-row-mt".to_string(),
                "1".to_string(),
                "-pix_fmt".to_string(),
                "yuv420p".to_string(),
            ]);
        }
        "prores_ks" | "prores_aw" | "prores" => {
            let profile = match quality {
                "low" => "0",
                "high" => "2",
                "very-high" | "near-lossless" => "3",
                _ => return Err("FFmpeg 视频质量选项无效".to_string()),
            };
            args.extend(["-profile:v".to_string(), profile.to_string()]);
            if video_encoder == "prores_ks" {
                args.extend(["-vendor".to_string(), "apl0".to_string()]);
                if quality == "near-lossless" {
                    args.extend(["-qscale:v".to_string(), "2".to_string()]);
                }
            }
            args.extend(["-pix_fmt".to_string(), "yuv422p10le".to_string()]);
        }
        other => return Err(format!("不支持的 FFmpeg 视频编码器: {other}")),
    }

    Ok(args)
}

fn build_audio_codec_args(audio_encoder: &str) -> Vec<String> {
    match audio_encoder {
        "libopus" => vec![
            "-c:a".to_string(),
            "libopus".to_string(),
            "-b:a".to_string(),
            "192k".to_string(),
        ],
        "libvorbis" => vec![
            "-c:a".to_string(),
            "libvorbis".to_string(),
            "-q:a".to_string(),
            "5".to_string(),
        ],
        _ => vec![
            "-c:a".to_string(),
            "aac".to_string(),
            "-b:a".to_string(),
            "192k".to_string(),
        ],
    }
}

fn flip_rgba_rows(src: &[u8], row_bytes: usize, dst: &mut Vec<u8>) {
    dst.resize(src.len(), 0);
    for (dst_row, src_row) in dst
        .chunks_exact_mut(row_bytes)
        .zip(src.chunks_exact(row_bytes).rev())
    {
        dst_row.copy_from_slice(src_row);
    }
}

#[tauri::command]
pub(crate) async fn check_ffmpeg_video_encoder(
    app: AppHandle,
    container: Option<String>,
    codec: Option<String>,
    has_audio: Option<bool>,
) -> FfmpegEncoderCheckResult {
    tauri::async_runtime::spawn_blocking(move || {
        let encoders = query_ffmpeg_encoders(&app);
        evaluate_ffmpeg_capabilities(
            encoders.as_ref(),
            container.as_deref(),
            codec.as_deref(),
            has_audio.unwrap_or(false),
        )
    })
    .await
    .unwrap_or_else(|_| FfmpegEncoderCheckResult {
        available: false,
        ffmpeg_found: false,
        video_encoder: None,
        audio_encoder: None,
        reason: Some("检测 FFmpeg 编码能力失败".to_string()),
    })
}

#[tauri::command]
pub(crate) async fn can_use_ffmpeg_video_encoder(
    app: AppHandle,
    container: Option<String>,
    codec: Option<String>,
    has_audio: Option<bool>,
) -> bool {
    check_ffmpeg_video_encoder(app, container, codec, has_audio)
        .await
        .available
}

struct PendingFfmpegKeyGuard<'a> {
    set: &'a Mutex<HashSet<PathBuf>>,
    key: PathBuf,
}

impl Drop for PendingFfmpegKeyGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.set.lock() {
            guard.remove(&self.key);
        }
    }
}

#[tauri::command]
pub(crate) async fn start_ffmpeg_video_export(
    app: AppHandle,
    output_path: String,
    media_path: Option<String>,
    container: Option<String>,
    codec: Option<String>,
    quality: String,
    fps: f64,
    start_ms: f64,
    end_ms: f64,
    frame_count: u64,
    width: u32,
    height: u32,
    pixel_format: Option<String>,
    flip_y: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<VideoExportRuntime>();
        let (resolved_container, resolved_codec) =
            validate_container_and_codec(container.as_deref(), codec.as_deref())?;

        if !fps.is_finite()
            || fps <= 0.0
            || fps > 240.0
            || !start_ms.is_finite()
            || start_ms < 0.0
            || !end_ms.is_finite()
            || end_ms <= start_ms
            || frame_count == 0
            || width < 16
            || width > 7680
            || height < 16
            || height > 4320
            || width % 2 != 0
            || height % 2 != 0
        {
            return Err("FFmpeg 视频导出参数无效".to_string());
        }

        let input_pix_fmt = pixel_format.unwrap_or_else(|| "png".to_string());
        let flip_y_enabled = flip_y.unwrap_or(false);
        let (expected_rgba_frame_bytes, flip_y_row_bytes) = match input_pix_fmt.as_str() {
            "rgba" => {
                let row_bytes = (width as usize)
                    .checked_mul(4)
                    .ok_or_else(|| "FFmpeg 视频帧行宽超出内存限制".to_string())?;
                let bytes = row_bytes
                    .checked_mul(height as usize)
                    .ok_or_else(|| "FFmpeg 视频帧尺寸超出内存限制".to_string())?;
                (Some(bytes), flip_y_enabled.then_some(row_bytes))
            }
            "png" => {
                if flip_y_enabled {
                    return Err("PNG 输入模式不支持垂直翻转".to_string());
                }
                (None, None)
            }
            _ => return Err("FFmpeg 帧像素格式无效".to_string()),
        };

        validate_video_export_path_for_container(&output_path, resolved_container)?;
        let output = prepare_video_export_path_inner(&output_path)?;
        let key = normalized_export_key(&output);

        let media = media_path
            .as_deref()
            .map(str::trim)
            .filter(|path| !path.is_empty())
            .map(PathBuf::from);
        if let Some(media_path_ref) = media.as_ref() {
            if !media_path_ref.is_absolute() || !media_path_ref.is_file() {
                return Err("FFmpeg 导出需要可访问的本地源视频文件".to_string());
            }
            if let Ok(canonical_media) = media_path_ref.canonicalize() {
                if canonical_media == key || paths_refer_to_same_entry(&canonical_media, &output) {
                    return Err("导出目标文件不能与源媒体文件相同".to_string());
                }
            }
        }

        let encoders = query_ffmpeg_encoders(&app);
        let check = evaluate_ffmpeg_capabilities(
            encoders.as_ref(),
            Some(resolved_container),
            Some(resolved_codec),
            media.is_some(),
        );
        if !check.available {
            return Err(check
                .reason
                .unwrap_or_else(|| "当前 FFmpeg 不支持所选封装或编码格式".to_string()));
        }
        let video_encoder = check
            .video_encoder
            .ok_or_else(|| "无法确定 FFmpeg 视频编码器".to_string())?;
        let video_codec_args =
            build_video_codec_args(&video_encoder, resolved_container, &quality, width, height)?;

        // Reserve key before spawning ffmpeg so concurrent calls cannot truncate an active output file.
        {
            let mut starting = runtime
                .starting_ffmpeg
                .lock()
                .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?;
            if starting.contains(&key) {
                return Err("该目标文件正在启动 FFmpeg 导出".to_string());
            }
            let sessions = runtime
                .ffmpeg_processes
                .lock()
                .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?;
            if sessions.contains_key(&key) {
                return Err("该目标文件已有正在运行的 FFmpeg 导出".to_string());
            }
            starting.insert(key.clone());
        }
        let _reserve_guard = PendingFfmpegKeyGuard {
            set: &runtime.starting_ffmpeg,
            key: key.clone(),
        };

        let duration_seconds = (end_ms - start_ms) / 1000.0;
        let mut process = ffmpeg_command(&app);
        if video_encoder == "libsvtav1" {
            // Suppress verbose SVT-AV1 startup banner so stderr keeps genuine error messages.
            process.env("SVT_LOG", "1");
        }
        process
            .arg("-hide_banner")
            .arg("-loglevel")
            .arg("error")
            .arg("-y");
        match input_pix_fmt.as_str() {
            "rgba" => {
                process
                    .arg("-f")
                    .arg("rawvideo")
                    .arg("-pix_fmt")
                    .arg("rgba")
                    .arg("-video_size")
                    .arg(format!("{width}x{height}"))
                    .arg("-framerate")
                    .arg(fps.to_string())
                    .arg("-i")
                    .arg("pipe:0");
            }
            "png" => {
                process
                    .arg("-f")
                    .arg("image2pipe")
                    .arg("-vcodec")
                    .arg("png")
                    .arg("-framerate")
                    .arg(fps.to_string())
                    .arg("-i")
                    .arg("pipe:0");
            }
            _ => unreachable!(),
        }
        if let Some(media) = media.as_ref() {
            process
                .arg("-ss")
                .arg((start_ms / 1000.0).to_string())
                .arg("-i")
                .arg(media);
        }
        process.arg("-map").arg("0:v:0");
        process.args(&video_codec_args);
        process
            .arg("-frames:v")
            .arg(frame_count.to_string())
            .arg("-t")
            .arg(duration_seconds.to_string());
        if let Some(audio_encoder) = check.audio_encoder.as_deref() {
            process.arg("-map").arg("1:a:0?");
            process.args(build_audio_codec_args(audio_encoder));
        }
        if matches!(resolved_container, "mp4" | "mov") {
            process.arg("-movflags").arg("+faststart");
        }
        process
            .arg(output.to_string_lossy().as_ref())
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        let mut child = process
            .spawn()
            .map_err(|error| format!("无法启动 FFmpeg 编码器: {error}"))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "无法获取 FFmpeg 标准输入管道".to_string())?;
        let stderr = child.stderr.take();
        let stderr_tail = Arc::new(Mutex::new(String::new()));
        let stderr_tail_clone = Arc::clone(&stderr_tail);
        let stderr_thread = stderr
            .map(|mut pipe| {
                thread::Builder::new()
                    .name("m7-ffmpeg-stderr".to_string())
                    .spawn(move || {
                        let mut collected = Vec::new();
                        let mut chunk = [0u8; 1024];
                        loop {
                            match pipe.read(&mut chunk) {
                                Ok(0) | Err(_) => break,
                                Ok(n) => {
                                    collected.extend_from_slice(&chunk[..n]);
                                    if collected.len() > MAX_FFMPEG_STDERR_BYTES {
                                        let excess = collected.len() - MAX_FFMPEG_STDERR_BYTES;
                                        collected.drain(..excess);
                                    }
                                }
                            }
                        }
                        if !collected.is_empty() {
                            if let Ok(mut guard) = stderr_tail_clone.lock() {
                                *guard = String::from_utf8_lossy(&collected).trim().to_string();
                            }
                        }
                    })
                    .ok()
            })
            .flatten();

        let (writer_tx, writer_rx) =
            mpsc::sync_channel::<FfmpegWriterCommand>(FFMPEG_WRITER_QUEUE_CAPACITY);
        let writer_error = Arc::new(Mutex::new(None));
        let writer_error_clone = Arc::clone(&writer_error);
        let writer_thread = match thread::Builder::new()
            .name("m7-ffmpeg-writer".to_string())
            .spawn(move || {
                run_ffmpeg_writer_loop(stdin, writer_rx, flip_y_row_bytes, writer_error_clone);
            }) {
            Ok(handle) => handle,
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                if let Some(handle) = stderr_thread {
                    let _ = handle.join();
                }
                return Err(format!("无法启动 FFmpeg 写入线程: {error}"));
            }
        };

        let session = Arc::new(FfmpegSession {
            writer_tx: Mutex::new(Some(writer_tx)),
            writer_thread: Mutex::new(Some(writer_thread)),
            writer_error,
            child: Mutex::new(Some(child)),
            stderr_tail,
            stderr_thread: Mutex::new(stderr_thread),
            expected_rgba_frame_bytes,
        });

        let mut sessions = runtime
            .ffmpeg_processes
            .lock()
            .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?;
        if sessions.contains_key(&key) {
            session.terminate();
            return Err("该目标文件已有正在运行的 FFmpeg 导出".to_string());
        }
        sessions.insert(key, session);
        Ok(())
    })
    .await
    .map_err(|error| format!("启动 FFmpeg 导出失败: {error}"))?
}

async fn enqueue_ffmpeg_writer_command(
    session: Arc<FfmpegSession>,
    command: FfmpegWriterCommand,
) -> Result<(), String> {
    if let Some(error) = session.last_writer_error() {
        return Err(error);
    }

    let sender = {
        let guard = session
            .writer_tx
            .lock()
            .map_err(|_| "FFmpeg 帧输入锁不可用".to_string())?;
        guard
            .clone()
            .ok_or_else(|| "FFmpeg 视频帧输入已关闭".to_string())?
    };

    match sender.try_send(command) {
        Ok(()) => Ok(()),
        Err(mpsc::TrySendError::Disconnected(_)) => Err(session
            .last_writer_error()
            .unwrap_or_else(|| "FFmpeg 视频帧写入通道已断开".to_string())),
        Err(mpsc::TrySendError::Full(cmd)) => {
            tauri::async_runtime::spawn_blocking(move || {
                if sender.send(cmd).is_err() {
                    return Err(session
                        .last_writer_error()
                        .unwrap_or_else(|| "FFmpeg 视频帧写入通道已断开".to_string()));
                }
                Ok(())
            })
            .await
            .map_err(|error| format!("FFmpeg 帧写入任务异常: {error}"))?
        }
    }
}

#[tauri::command]
pub(crate) async fn write_ffmpeg_video_frame(
    runtime: State<'_, VideoExportRuntime>,
    request: Request<'_>,
) -> Result<(), String> {
    let (output_path, bytes): (String, Vec<u8>) = match request.body() {
        InvokeBody::Raw(raw) => {
            let path_hex = header_str(&request, "x-output-path-hex")?;
            (decode_hex_utf8(path_hex)?, raw.clone())
        }
        InvokeBody::Json(value) => {
            let output_path = value
                .get("outputPath")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "缺少 FFmpeg 导出路径".to_string())?
                .to_string();
            let frame_value = value
                .get("pngFrame")
                .ok_or_else(|| "缺少 FFmpeg 视频帧数据".to_string())?;
            let frame = parse_json_byte_array(frame_value, "FFmpeg 视频帧数据")?;
            (output_path, frame)
        }
    };

    if bytes.is_empty() {
        return Err("FFmpeg 视频帧数据不能为空".to_string());
    }

    let path = validate_video_export_path(&output_path)?;
    let key = normalized_export_key(&path);
    let session = runtime
        .ffmpeg_processes
        .lock()
        .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?
        .get(&key)
        .cloned()
        .ok_or_else(|| "FFmpeg 导出会话不存在".to_string())?;

    if let Some(expected_len) = session.expected_rgba_frame_bytes {
        if bytes.len() != expected_len {
            return Err(format!(
                "FFmpeg RGBA 视频帧字节数无效：期望 {expected_len}，实际 {}",
                bytes.len()
            ));
        }
    }

    enqueue_ffmpeg_writer_command(session, FfmpegWriterCommand::WriteFrame(bytes)).await
}

#[tauri::command]
pub(crate) async fn repeat_ffmpeg_video_frame(
    runtime: State<'_, VideoExportRuntime>,
    output_path: String,
    count: u32,
) -> Result<(), String> {
    if count == 0 || count > MAX_FFMPEG_REPEAT_COUNT {
        return Err(format!(
            "FFmpeg 帧复用次数必须在 1 到 {MAX_FFMPEG_REPEAT_COUNT} 之间"
        ));
    }

    let path = validate_video_export_path(&output_path)?;
    let key = normalized_export_key(&path);
    let session = runtime
        .ffmpeg_processes
        .lock()
        .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?
        .get(&key)
        .cloned()
        .ok_or_else(|| "FFmpeg 导出会话不存在".to_string())?;

    enqueue_ffmpeg_writer_command(session, FfmpegWriterCommand::RepeatLastFrame(count)).await
}

#[tauri::command]
pub(crate) async fn finish_ffmpeg_video_export(
    app: AppHandle,
    output_path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<VideoExportRuntime>();
        let path = validate_video_export_path(&output_path)?;
        let key = normalized_export_key(&path);
        let session = runtime
            .ffmpeg_processes
            .lock()
            .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?
            .remove(&key)
            .ok_or_else(|| "FFmpeg 导出会话不存在".to_string())?;

        // Close the command channel so the writer thread flushes queued frames and closes stdin.
        if let Ok(mut tx_guard) = session.writer_tx.lock() {
            tx_guard.take();
        }
        if let Ok(mut writer_guard) = session.writer_thread.lock() {
            if let Some(handle) = writer_guard.take() {
                let _ = handle.join();
            }
        }
        let status = {
            let mut child_guard = session
                .child
                .lock()
                .map_err(|_| "FFmpeg 进程锁不可用".to_string())?;
            let mut child = child_guard
                .take()
                .ok_or_else(|| "FFmpeg 导出进程已结束".to_string())?;
            child
                .wait()
                .map_err(|error| format!("等待 FFmpeg 完成失败: {error}"))?
        };
        if let Ok(mut stderr_guard) = session.stderr_thread.lock() {
            if let Some(handle) = stderr_guard.take() {
                let _ = handle.join();
            }
        }
        if !status.success() {
            let detail = session
                .stderr_tail
                .lock()
                .ok()
                .map(|guard| guard.clone())
                .unwrap_or_default();
            if !detail.is_empty() {
                return Err(format!("FFmpeg 编码失败（{status}）: {detail}"));
            }
            if let Some(writer_err) = session.last_writer_error() {
                return Err(writer_err);
            }
            return Err(format!("FFmpeg 编码失败，退出状态: {status}"));
        }
        if let Some(writer_err) = session.last_writer_error() {
            return Err(writer_err);
        }

        OpenOptions::new()
            .write(true)
            .open(&path)
            .and_then(|file| file.sync_all())
            .map_err(|error| format!("无法同步 FFmpeg 输出文件: {error}"))
    })
    .await
    .map_err(|error| format!("完成 FFmpeg 导出失败: {error}"))?
}

#[tauri::command]
pub(crate) async fn cancel_ffmpeg_video_export(
    app: AppHandle,
    output_path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let runtime = app.state::<VideoExportRuntime>();
        let validated = validate_video_export_path(&output_path)?;
        let key = normalized_export_key(&validated);
        let session = runtime
            .ffmpeg_processes
            .lock()
            .map_err(|_| "FFmpeg 导出会话状态不可用".to_string())?
            .remove(&key);
        if let Some(session) = session {
            session.terminate();
        }

        cancel_video_export_file_inner(&runtime, output_path)
    })
    .await
    .map_err(|error| format!("取消 FFmpeg 导出失败: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_encoders(names: &[&str]) -> HashSet<String> {
        names.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn parse_ffmpeg_encoder_names_extracts_valid_entries() {
        let stdout = "\
Encoders:
 V..... = Video
 ------
 V....D libx264              libx264 H.264 / AVC
 V..... libsvtav1            SVT-AV1
 A....D libopus              libopus Opus
";
        let parsed = parse_ffmpeg_encoder_names(stdout, "");
        assert!(parsed.contains("libx264"));
        assert!(parsed.contains("libsvtav1"));
        assert!(parsed.contains("libopus"));
        assert!(!parsed.contains("Encoders:"));
    }

    #[test]
    fn validate_container_and_codec_enforces_matrix() {
        assert_eq!(validate_container_and_codec(None, None).unwrap(), ("mp4", "avc"));
        assert_eq!(
            validate_container_and_codec(Some("webm"), None).unwrap(),
            ("webm", "vp9")
        );
        assert_eq!(
            validate_container_and_codec(Some("mov"), Some("prores")).unwrap(),
            ("mov", "prores")
        );
        assert_eq!(
            validate_container_and_codec(Some("mkv"), Some("av1")).unwrap(),
            ("mkv", "av1")
        );
        assert!(validate_container_and_codec(Some("webm"), Some("avc")).is_err());
        assert!(validate_container_and_codec(Some("mp4"), Some("prores")).is_err());
        assert!(validate_container_and_codec(Some("mov"), Some("vp8")).is_err());
    }

    #[test]
    fn evaluate_capabilities_prefers_svtav1_and_checks_audio() {
        let encoders = sample_encoders(&["libsvtav1", "libaom-av1", "libopus"]);
        let ok = evaluate_ffmpeg_capabilities(Some(&encoders), Some("webm"), Some("av1"), true);
        assert!(ok.available);
        assert_eq!(ok.video_encoder.as_deref(), Some("libsvtav1"));
        assert_eq!(ok.audio_encoder.as_deref(), Some("libopus"));

        let fallback_aom = sample_encoders(&["libaom-av1", "aac"]);
        let ok_aom =
            evaluate_ffmpeg_capabilities(Some(&fallback_aom), Some("mp4"), Some("av1"), true);
        assert!(ok_aom.available);
        assert_eq!(ok_aom.video_encoder.as_deref(), Some("libaom-av1"));
        assert_eq!(ok_aom.audio_encoder.as_deref(), Some("aac"));

        let missing_webm_audio = sample_encoders(&["libvpx-vp9", "aac"]);
        let fail = evaluate_ffmpeg_capabilities(
            Some(&missing_webm_audio),
            Some("webm"),
            Some("vp9"),
            true,
        );
        assert!(!fail.available);
        assert!(fail.reason.unwrap().contains("Opus"));
    }

    #[test]
    fn build_video_codec_args_sets_hvc1_tag_for_mp4_and_mov_only() {
        let mp4 = build_video_codec_args("libx265", "mp4", "high", 1920, 1080).unwrap();
        assert!(mp4.windows(2).any(|w| w == ["-tag:v", "hvc1"]));
        let mkv = build_video_codec_args("libx265", "mkv", "high", 1920, 1080).unwrap();
        assert!(!mkv.windows(2).any(|w| w == ["-tag:v", "hvc1"]));
    }

    #[test]
    fn flip_rgba_rows_reverses_vertical_order() {
        // 2x2 image, 8 bytes per row
        let src = vec![
            1, 2, 3, 4, 5, 6, 7, 8, // row 0 (bottom)
            9, 10, 11, 12, 13, 14, 15, 16, // row 1 (top)
        ];
        let mut dst = Vec::new();
        flip_rgba_rows(&src, 8, &mut dst);
        assert_eq!(
            dst,
            vec![
                9, 10, 11, 12, 13, 14, 15, 16,
                1, 2, 3, 4, 5, 6, 7, 8,
            ]
        );
    }

    #[test]
    fn ffmpeg_writer_loop_handles_write_flip_and_repeat() {
        let (tx, rx) = mpsc::sync_channel::<FfmpegWriterCommand>(4);
        let error = Arc::new(Mutex::new(None));
        let mut sink = Vec::<u8>::new();
        tx.send(FfmpegWriterCommand::WriteFrame(vec![
            1, 2, 3, 4, 5, 6, 7, 8,
        ]))
        .unwrap();
        tx.send(FfmpegWriterCommand::RepeatLastFrame(2)).unwrap();
        drop(tx);
        run_ffmpeg_writer_loop(&mut sink, rx, Some(4), Arc::clone(&error));
        assert!(error.lock().unwrap().is_none());
        assert_eq!(
            sink,
            vec![
                5, 6, 7, 8, 1, 2, 3, 4,
                5, 6, 7, 8, 1, 2, 3, 4,
                5, 6, 7, 8, 1, 2, 3, 4,
            ]
        );
    }

    #[test]
    fn ffmpeg_writer_loop_rejects_repeat_without_previous_frame() {
        let (tx, rx) = mpsc::sync_channel::<FfmpegWriterCommand>(2);
        let error = Arc::new(Mutex::new(None));
        let mut sink = Vec::<u8>::new();
        tx.send(FfmpegWriterCommand::RepeatLastFrame(1)).unwrap();
        drop(tx);
        run_ffmpeg_writer_loop(&mut sink, rx, None, Arc::clone(&error));
        assert!(error.lock().unwrap().is_some());
        assert!(sink.is_empty());
    }
}
