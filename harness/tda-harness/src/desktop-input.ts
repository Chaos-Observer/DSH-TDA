export class DesktopInputError extends Error {}
export function desktopField(value: unknown, max = 120): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) {
    throw new DesktopInputError('请检查必填内容与字数。');
  }
  return value.trim();
}
