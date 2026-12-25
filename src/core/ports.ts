export interface Clock {
  now(): number;
}

export interface Storage {
  load(): Promise<string | null>;
  save(json: string): Promise<void>;
}
