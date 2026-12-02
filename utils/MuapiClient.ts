import axios, { AxiosInstance, AxiosResponse } from 'axios';

const BASE_URL = 'https://api.muapi.ai/api/v1';

export interface PollOptions {
  maxWaitMs?: number;
  pollIntervalMs?: number;
}

export interface TaskResult {
  request_id?: string;
  status?: string;
  outputs?: unknown[];
  error?: string;
  [key: string]: unknown;
}

export interface SubmitResponse {
  request_id?: string;
  [key: string]: unknown;
}

function createClient(apiKey: string): AxiosInstance {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    timeout: 60_000,
  });
}

export async function submitTask(
  endpoint: string,
  params: Record<string, unknown>,
  apiKey: string,
): Promise<SubmitResponse> {
  const response: AxiosResponse<SubmitResponse> = await createClient(apiKey).post(`/${endpoint}`, params);
  return response.data;
}

export async function getTaskResult(requestId: string, apiKey: string): Promise<TaskResult> {
  const response: AxiosResponse<TaskResult> = await createClient(apiKey).get(
    `/predictions/${encodeURIComponent(requestId)}/result`,
  );
  return response.data;
}

export async function pollForResult(
  requestId: string,
  apiKey: string,
  options: PollOptions = {},
): Promise<TaskResult> {
  const maxWaitMs = options.maxWaitMs ?? 900_000;
  const pollIntervalMs = options.pollIntervalMs ?? 3_000;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    const result = await getTaskResult(requestId, apiKey);
    const status = result.status?.toLowerCase();

    if (status === 'completed' || status === 'succeeded') return result;
    if (status === 'failed' || status === 'error' || status === 'canceled' || status === 'cancelled') {
      throw new Error(`Task ${requestId} ${status}: ${result.error ?? 'Unknown error'}`);
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, remainingMs)));
    }
  }

  throw new Error(`Task ${requestId} did not complete within ${maxWaitMs / 1000}s`);
}
