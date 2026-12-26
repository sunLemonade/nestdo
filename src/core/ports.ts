export interface Clock {
  now(): number;
}

export interface Storage {
  load(): Promise<string | null>;
  save(json: string): Promise<void>;
  /**
   * 把无法解析或校验失败的原始数据另存为带 `.corrupt` 后缀的备份，
   * 并移走原数据文件，使下一次启动从空状态开始。
   */
  backupCorrupt(raw: string): Promise<void>;
}
