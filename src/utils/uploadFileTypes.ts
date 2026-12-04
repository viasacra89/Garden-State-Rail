export function isWordFile(file: File): boolean {
  const name = (file.name || '').trim().toLowerCase();
  const type = (file.type || '').trim().toLowerCase();
  return (
    name.endsWith('.docx') ||
    name.endsWith('.doc') ||
    type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    type === 'application/msword' ||
    type === 'application/rtf' ||
    type === 'text/rtf'
  );
}

export function isPdfFile(file: File): boolean {
  const name = (file.name || '').trim().toLowerCase();
  const type = (file.type || '').trim().toLowerCase();
  return name.endsWith('.pdf') || type === 'application/pdf' || type === 'application/x-pdf';
}

export function isSupportedUploadFile(file: File): boolean {
  return isPdfFile(file) || isWordFile(file);
}
