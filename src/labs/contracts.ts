// Each lab accepts an injected request transport; tests use in-memory mocks.
export type LabRequest = {
  path: string;
  method?: "GET" | "POST";
  body?: Record<string, unknown> | FormData;
  idempotencyKey?: string;
  maxResponseBytes?: number;
};
export type LabJson = (request: LabRequest) => Promise<unknown>;
