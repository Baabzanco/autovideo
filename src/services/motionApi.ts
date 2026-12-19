import type {MotionDefinition} from '../types/motion';

export interface CustomMotionsListResponse {
  motions: MotionDefinition[];
  invalidFolders: Array<{folder: string; reason: string}>;
}

export interface MotionCodeResponse {
  id: string;
  code: string;
  isBuiltIn: boolean;
  config: MotionDefinition;
}

export interface MotionValidateResponse {
  valid: boolean;
  error?: string;
  line?: number;
  column?: number;
  hasComponentExport?: boolean;
}

async function parseApiError(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as {error?: string};
    if (data && typeof data.error === 'string' && data.error.trim() !== '') {
      return data.error;
    }
  } catch {
    // Ignore JSON error
  }
  return `${fallback} (HTTP ${response.status})`;
}

export async function fetchCustomMotions(): Promise<CustomMotionsListResponse> {
  const response = await fetch('/api/motions');
  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to load custom motions'));
  }
  return (await response.json()) as CustomMotionsListResponse;
}

export async function fetchMotionSourceCode(id: string): Promise<MotionCodeResponse> {
  const response = await fetch(`/api/motions/${encodeURIComponent(id)}/code`);
  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to load motion source code'));
  }
  return (await response.json()) as MotionCodeResponse;
}

export async function validateMotionTsx(code: string): Promise<MotionValidateResponse> {
  const response = await fetch('/api/motions/validate', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code}),
  });
  return (await response.json()) as MotionValidateResponse;
}

export async function saveMotionSourceCode(
  id: string,
  code: string,
): Promise<MotionDefinition> {
  const response = await fetch(`/api/motions/${encodeURIComponent(id)}/code`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code}),
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to save motion code'));
  }
  const data = (await response.json()) as {motion: MotionDefinition};
  return data.motion;
}

export async function importMotionFiles(
  files: File[],
  metadata?: {id?: string; name?: string; category?: string},
): Promise<MotionDefinition> {
  const formData = new FormData();
  const relativePaths: string[] = [];

  for (const file of files) {
    const rel =
      (file as File & {webkitRelativePath?: string}).webkitRelativePath || file.name;
    relativePaths.push(rel);
    formData.append('files', file, file.name);
  }

  formData.append('relativePaths', JSON.stringify(relativePaths));
  if (metadata?.id) formData.append('id', metadata.id);
  if (metadata?.name) formData.append('name', metadata.name);
  if (metadata?.category) formData.append('category', metadata.category);

  const response = await fetch('/api/motions/import', {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to import motion package'));
  }
  const data = (await response.json()) as {motion: MotionDefinition};
  return data.motion;
}

export async function importMotionFromCode(payload: {
  id: string;
  name: string;
  description?: string;
  category?: string;
  defaultDurationInFrames?: number;
  code: string;
}): Promise<MotionDefinition> {
  const response = await fetch('/api/motions/import', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to save custom motion'));
  }
  const data = (await response.json()) as {motion: MotionDefinition};
  return data.motion;
}

export async function deleteCustomMotionApi(id: string): Promise<void> {
  const response = await fetch(`/api/motions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response, 'Failed to delete motion'));
  }
}
