export const passwordPlaceholder = '8文字以上（英字・数字・記号）';
export function passwordValidationMessage(value: string): string {
  if (
    Array.from(value).length < 8 ||
    !/[A-Za-z]/.test(value) ||
    !/[0-9]/.test(value) ||
    !/[\p{P}\p{S}]/u.test(value) ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  )
    return '英字・数字・記号を含む8文字以上で入力してください';
  if (new TextEncoder().encode(value).length > 72) return 'パスワードが長すぎます';
  return '';
}
