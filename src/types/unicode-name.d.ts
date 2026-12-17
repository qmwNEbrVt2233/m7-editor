declare module 'unicode-name' {
  export function unicodeBaseName(char: string | number): string | undefined
  export function unicodeCorrectName(char: string | number): string | undefined
  export function unicodeAliases(char: string | number): Record<string, string[]> | undefined
  export function unicodeType(char: string | number): string | undefined
  export function unicodeLabel(char: string | number): string | undefined
  export function unicodeReadableName(char: string | number): string | undefined
  export function unicodeSequenceName(char: string): string | undefined
  export function unicodeQualifiedSequenceName(char: string): string | undefined
  export function unicodeName(char: string | number): string | undefined
}
