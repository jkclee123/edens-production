export class CdfError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export function forbidden() {
  return new CdfError(403, "沒有權限存取此課務紀錄。");
}

export function staleRevision() {
  return new CdfError(409, "紀錄已更新，請重新載入後再修改。");
}

export function notInitialized() {
  return new CdfError(400, "尚未匯入課務資料。");
}
