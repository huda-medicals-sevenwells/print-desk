const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'Huda Medicals Print Orders';
const DRIVE_FILE_ID_REGEX = /^([a-zA-Z0-9_-]{10,80})$/;

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export interface DriveUploadResult {
  driveFileId: string;
  driveLink: string;
  drivePreviewUrl: string;
}

export function extractDriveFileId(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname !== 'drive.google.com') return null;

    const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,80})/);
    if (pathMatch && DRIVE_FILE_ID_REGEX.test(pathMatch[1])) {
      return pathMatch[1];
    }

    const idParam = parsed.searchParams.get('id');
    if (idParam && DRIVE_FILE_ID_REGEX.test(idParam)) {
      return idParam;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildDrivePreviewUrl(rawUrl: string): string {
  const id = extractDriveFileId(rawUrl);
  return id ? `https://drive.google.com/file/d/${id}/preview` : '';
}

export function buildDriveDownloadUrl(rawUrl: string): string {
  const id = extractDriveFileId(rawUrl);
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : '';
}

async function driveFetch(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  return res;
}

async function findOrCreatePrintFolder(accessToken: string): Promise<string | null> {
  const query = encodeURIComponent(
    `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const searchRes = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (searchRes.ok) {
    const data = (await searchRes.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) {
      return data.files[0].id;
    }
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    return null;
  }
  const created = (await createRes.json()) as { id?: string };
  return created.id || null;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  file: File,
  boundary: string,
): Blob {
  const mimeType = file.type || 'application/octet-stream';
  const metaPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n`;
  const fileHeader =
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footer = `\r\n--${boundary}--`;
  return new Blob([metaPart, fileHeader, file, footer], {
    type: `multipart/related; boundary=${boundary}`,
  });
}

export async function uploadFileToDrive(params: {
  accessToken: string;
  file: File;
  tokenNumber: string;
  shareWithEmail: string;
  uploaderEmail: string;
}): Promise<DriveUploadResult> {
  const { accessToken, file, tokenNumber, shareWithEmail, uploaderEmail } = params;

  const folderId = await findOrCreatePrintFolder(accessToken);
  const safeBaseName = file.name.replace(/[^\w.\- ()]/g, '_').trim().slice(0, 120) || 'document';
  const metadata: Record<string, unknown> = {
    name: `${tokenNumber}_${safeBaseName}`,
    ...(folderId ? { parents: [folderId] } : {}),
  };

  const boundary = `printdesk_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const body = buildMultipartBody(metadata, file, boundary);

  const uploadRes = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );

  if (!uploadRes.ok) {
    throw new Error('Could not save document to Google Drive. Please try again.');
  }

  const uploaded = (await uploadRes.json()) as {
    id?: string;
    webViewLink?: string;
  };
  if (!uploaded.id || !DRIVE_FILE_ID_REGEX.test(uploaded.id)) {
    throw new Error('Google Drive did not return a valid file reference.');
  }

  // Share this single uploaded document read-only with the shop owner account.
  const targetEmail = shareWithEmail.trim().toLowerCase();
  const selfEmail = uploaderEmail.trim().toLowerCase();
  if (targetEmail && targetEmail !== selfEmail) {
    await driveFetch(
      `${DRIVE_API_BASE}/files/${uploaded.id}/permissions?sendNotificationEmail=false`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'user',
          role: 'reader',
          emailAddress: targetEmail,
        }),
      },
    );
  }

  const driveLink =
    uploaded.webViewLink && uploaded.webViewLink.startsWith('https://drive.google.com/')
      ? uploaded.webViewLink
      : `https://drive.google.com/file/d/${uploaded.id}/view`;

  return {
    driveFileId: uploaded.id,
    driveLink,
    drivePreviewUrl: `https://drive.google.com/file/d/${uploaded.id}/preview`,
  };
}

export async function trashDriveFile(
  accessToken: string,
  driveFileId: string,
): Promise<boolean> {
  if (!DRIVE_FILE_ID_REGEX.test(driveFileId)) {
    return false;
  }
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${driveFileId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trashed: true }),
  });
  return res.ok;
}
