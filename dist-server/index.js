// server/index.ts
import fs10 from "node:fs";
import path8 from "node:path";
import { fileURLToPath as fileURLToPath4 } from "node:url";
import cors2 from "cors";
import dotenv from "dotenv";
import express2 from "express";

// server/routes/media.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import fsp2 from "node:fs/promises";
import os from "node:os";
import path2 from "node:path";
import { Router } from "express";
import multer from "multer";

// src/types/media.ts
import { z } from "zod";
var IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif"];
var AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "aac"];
var VIDEO_EXTENSIONS = ["mp4", "mov", "webm"];
var ALL_MEDIA_EXTENSIONS = [
  ...IMAGE_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS
];
var mediaAssetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["image", "audio", "video"]),
  relativePath: z.string().min(1).refine(
    (value) => !value.startsWith("/") && !value.includes("..") && !/^[a-zA-Z]:/.test(value),
    "Asset path must be relative to the project directory."
  ),
  folder: z.string().refine(
    (value) => !value.startsWith("/") && !value.includes("..") && !value.includes("\\") && !/^[a-zA-Z]:/.test(value),
    "Folder path must be relative to the assets directory."
  ).optional(),
  durationSeconds: z.number().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  codec: z.string().optional(),
  sizeBytes: z.number().int().nonnegative(),
  importedAt: z.string().min(1),
  missing: z.boolean().optional()
});
function deriveFolderFromRelativePath(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  const withoutAssets = normalized.startsWith("assets/") ? normalized.slice("assets/".length) : normalized;
  const lastSlash = withoutAssets.lastIndexOf("/");
  if (lastSlash === -1) return "";
  return withoutAssets.slice(0, lastSlash);
}
function getExtension(filename) {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return "";
  return filename.slice(idx + 1).toLowerCase();
}
function getMediaAssetTypeFromFilename(filename) {
  const ext = getExtension(filename);
  if (IMAGE_EXTENSIONS.includes(ext)) return "image";
  if (AUDIO_EXTENSIONS.includes(ext)) return "audio";
  if (VIDEO_EXTENSIONS.includes(ext)) return "video";
  return null;
}

// server/services/mediaProbe.ts
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
function parsePngDimensions(buf) {
  if (buf.length < 24) return null;
  if (buf.readUInt32BE(0) !== 2303741511) return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}
function parseGifDimensions(buf) {
  if (buf.length < 10) return null;
  const header = buf.subarray(0, 6).toString("ascii");
  if (header !== "GIF87a" && header !== "GIF89a") return null;
  return {
    width: buf.readUInt16LE(6),
    height: buf.readUInt16LE(8)
  };
}
function parseWebpDimensions(buf) {
  if (buf.length < 30) return null;
  if (buf.subarray(0, 4).toString("ascii") !== "RIFF") return null;
  if (buf.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8 " && buf.length >= 30) {
    return {
      width: buf.readUInt16LE(26) & 16383,
      height: buf.readUInt16LE(28) & 16383
    };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 16383) + 1,
      height: (bits >> 14 & 16383) + 1
    };
  }
  if (chunk === "VP8X" && buf.length >= 30) {
    const w = (buf[24] | buf[25] << 8 | buf[26] << 16) + 1;
    const h = (buf[27] | buf[28] << 8 | buf[29] << 16) + 1;
    return { width: w, height: h };
  }
  return null;
}
function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 255 || buf[1] !== 216) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 255) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 216 || marker === 217) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buf.length) break;
    const segLen = buf.readUInt16BE(offset + 2);
    const isSof = marker >= 192 && marker <= 195 || marker >= 197 && marker <= 199 || marker >= 201 && marker <= 203 || marker >= 205 && marker <= 207;
    if (isSof && offset + 9 <= buf.length) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7)
      };
    }
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}
async function probeImageFallback(filePath) {
  try {
    const fd = await fs.open(filePath, "r");
    try {
      const buf = Buffer.alloc(65536);
      const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
      const slice = buf.subarray(0, bytesRead);
      const dims = parsePngDimensions(slice) ?? parseGifDimensions(slice) ?? parseWebpDimensions(slice) ?? parseJpegDimensions(slice);
      if (dims && dims.width > 0 && dims.height > 0) {
        return { width: dims.width, height: dims.height };
      }
    } finally {
      await fd.close();
    }
  } catch {
  }
  return {};
}
async function probeMediaFile(filePath, assetType) {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        filePath
      ],
      { timeout: 5e3, maxBuffer: 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout);
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s.codec_type === "video");
    const audioStream = streams.find((s) => s.codec_type === "audio");
    const primaryStream = assetType === "audio" ? audioStream : videoStream ?? audioStream;
    const rawDuration = parsed.format?.duration ?? primaryStream?.duration ?? videoStream?.duration;
    const parsedDuration = rawDuration !== void 0 ? Number(rawDuration) : NaN;
    const durationSeconds = assetType !== "image" && Number.isFinite(parsedDuration) && parsedDuration > 0 ? Number(parsedDuration.toFixed(3)) : void 0;
    const width = videoStream?.width && videoStream.width > 0 ? Math.trunc(videoStream.width) : void 0;
    const height = videoStream?.height && videoStream.height > 0 ? Math.trunc(videoStream.height) : void 0;
    const codec = primaryStream?.codec_name;
    if (assetType === "image" && (!width || !height)) {
      const fallbackDims = await probeImageFallback(filePath);
      return {
        width: fallbackDims.width,
        height: fallbackDims.height,
        codec
      };
    }
    return { durationSeconds, width, height, codec };
  } catch {
    if (assetType === "image") {
      return probeImageFallback(filePath);
    }
    return {};
  }
}

// server/services/mediaStore.ts
import fs2 from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var ROOT_DIR = path.resolve(__dirname, "..", "..");
var PROJECTS_ROOT_DIR = path.resolve(ROOT_DIR, "projects");
var PROJECT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
function sanitizeProjectId(raw) {
  if (raw === void 0 || raw === null || raw === "") {
    return "default-project";
  }
  if (typeof raw !== "string" || !PROJECT_ID_PATTERN.test(raw)) {
    throw new Error("Invalid projectId. Use 1-64 alphanumeric, dash, or underscore characters.");
  }
  return raw;
}
function sanitizeFolderSegment(segment) {
  const cleaned = segment.trim().replace(/[\0<>:"|?*]/g, "").replace(/^[.\s]+|[.\s]+$/g, "").replace(/\s+/g, " ");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new Error(`Invalid folder name segment: "${segment}".`);
  }
  return cleaned;
}
function sanitizeFolderPath(raw) {
  if (raw === void 0 || raw === null) return "";
  if (typeof raw !== "string") {
    throw new Error("Invalid folder path.");
  }
  const trimmed = raw.trim().replace(/\\/g, "/");
  if (trimmed === "" || trimmed === "/") return "";
  if (trimmed.includes("\0") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error("Invalid folder path.");
  }
  const rawSegments = trimmed.split("/").filter((seg) => seg.trim() !== "");
  if (rawSegments.length === 0) return "";
  const safeSegments = [];
  for (const seg of rawSegments) {
    if (seg === "." || seg === "..") {
      throw new Error("Folder path cannot contain traversal segments.");
    }
    safeSegments.push(sanitizeFolderSegment(seg));
  }
  return safeSegments.join("/");
}
function resolveContainedFolderPath(paths, folder) {
  const normalized = sanitizeFolderPath(folder);
  if (!normalized) {
    return paths.assetsDir;
  }
  const resolved = path.resolve(paths.assetsDir, normalized);
  if (!resolved.startsWith(paths.assetsDir + path.sep)) {
    throw new Error("Resolved folder path escapes project assets directory.");
  }
  return resolved;
}
function resolveProjectMediaPaths(rawProjectId) {
  const projectId = sanitizeProjectId(rawProjectId);
  const projectDir = path.resolve(PROJECTS_ROOT_DIR, projectId);
  if (!projectDir.startsWith(PROJECTS_ROOT_DIR + path.sep)) {
    throw new Error("Project path escapes workspace projects directory.");
  }
  const assetsDir = path.resolve(projectDir, "assets");
  const manifestPath = path.resolve(projectDir, "assets.json");
  if (!assetsDir.startsWith(projectDir + path.sep) || !manifestPath.startsWith(projectDir + path.sep)) {
    throw new Error("Resolved asset path escapes project directory.");
  }
  return { projectId, projectDir, assetsDir, manifestPath };
}
function ensureProjectAssetDirs(paths) {
  fs2.mkdirSync(paths.assetsDir, { recursive: true });
}
function resolveContainedAssetPath(paths, relativePath) {
  if (typeof relativePath !== "string" || relativePath.trim() === "") return null;
  const resolved = path.resolve(paths.projectDir, relativePath);
  if (!resolved.startsWith(paths.assetsDir + path.sep)) {
    return null;
  }
  return resolved;
}
async function listMediaFolders(paths) {
  ensureProjectAssetDirs(paths);
  const folders = [];
  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".")) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      folders.push(rel);
      await walk(path.resolve(dir, entry.name), rel);
    }
  }
  await walk(paths.assetsDir, "");
  return folders.sort((a, b) => a.localeCompare(b, void 0, { numeric: true, sensitivity: "base" }));
}
async function ensureMediaFolder(paths, rawFolder) {
  const folder = sanitizeFolderPath(rawFolder);
  ensureProjectAssetDirs(paths);
  if (!folder) return "";
  const targetDir = resolveContainedFolderPath(paths, folder);
  await fsp.mkdir(targetDir, { recursive: true });
  return folder;
}
async function readAssetsManifest(paths) {
  try {
    const raw = await fsp.readFile(paths.manifestPath, "utf-8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const assets = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const asset = item;
      const resolvedFile = resolveContainedAssetPath(paths, asset.relativePath);
      const exists = resolvedFile ? fs2.existsSync(resolvedFile) : false;
      const derivedFolder = typeof asset.folder === "string" ? asset.folder : deriveFolderFromRelativePath(asset.relativePath);
      assets.push({
        ...asset,
        folder: derivedFolder,
        missing: !exists
      });
    }
    return assets;
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}
async function writeAssetsManifest(paths, assets) {
  ensureProjectAssetDirs(paths);
  const serializable = assets.map(({ missing: _missing, ...rest }) => rest);
  await fsp.writeFile(paths.manifestPath, JSON.stringify(serializable, null, 2), "utf-8");
}
function sanitizeAssetFilename(originalName) {
  const base = path.basename(originalName || "asset");
  const ext = path.extname(base).toLowerCase();
  const stem = path.basename(base, path.extname(base)).replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return `${stem || "asset"}${ext}`;
}
function allocateUniqueAssetPath(targetDir, sanitizedFilename) {
  const ext = path.extname(sanitizedFilename);
  const stem = path.basename(sanitizedFilename, ext);
  let candidate = sanitizedFilename;
  let counter = 1;
  while (fs2.existsSync(path.resolve(targetDir, candidate))) {
    candidate = `${stem}-${counter}${ext}`;
    counter += 1;
  }
  return {
    filename: candidate,
    absolutePath: path.resolve(targetDir, candidate)
  };
}

// server/routes/media.ts
var uploadTempDir = path2.resolve(os.tmpdir(), "autovideogenerator-uploads");
fs3.mkdirSync(uploadTempDir, { recursive: true });
var upload = multer({
  dest: uploadTempDir,
  limits: {
    fileSize: 250 * 1024 * 1024,
    files: 100
  },
  fileFilter: (_req, file, cb) => {
    const assetType = getMediaAssetTypeFromFilename(file.originalname);
    if (!assetType) {
      cb(new Error(`Unsupported media file type: ${file.originalname}`));
      return;
    }
    cb(null, true);
  }
});
function handleMultipart(req, res, next) {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.includes("multipart/form-data")) {
    next();
    return;
  }
  upload.array("files", 100)(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "File upload failed." });
      return;
    }
    next();
  });
}
async function copyFileSafe(srcPath, destPath) {
  try {
    await fsp2.rename(srcPath, destPath);
  } catch (err) {
    if (err.code === "EXDEV") {
      await fsp2.copyFile(srcPath, destPath);
      await fsp2.unlink(srcPath);
    } else {
      throw err;
    }
  }
}
function isAssetInsideFolder(asset, folder) {
  const assetFolder = (asset.folder ?? "").replace(/\\/g, "/");
  return assetFolder === folder || assetFolder.startsWith(`${folder}/`);
}
var mediaRouter = Router();
mediaRouter.get("/list", async (req, res) => {
  try {
    const paths = resolveProjectMediaPaths(req.query.projectId);
    const [assets, folders] = await Promise.all([
      readAssetsManifest(paths),
      listMediaFolders(paths)
    ]);
    const missingCount = assets.filter((asset) => asset.missing).length;
    res.json({
      projectId: paths.projectId,
      assets,
      folders,
      missingCount
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to list assets." });
  }
});
mediaRouter.post("/folders", async (req, res) => {
  try {
    const body = req.body;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = body?.folder;
    const paths = resolveProjectMediaPaths(rawProjectId);
    const folder = sanitizeFolderPath(rawFolder);
    if (!folder) {
      res.status(400).json({ error: "Folder name cannot be empty." });
      return;
    }
    await ensureMediaFolder(paths, folder);
    const folders = await listMediaFolders(paths);
    res.status(201).json({
      projectId: paths.projectId,
      folder,
      folders
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create folder." });
  }
});
mediaRouter.delete("/folders", async (req, res) => {
  try {
    const body = req.body;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = req.query.folder ?? body?.folder;
    const deleteFiles = req.query.deleteFiles === "true" || body?.deleteFiles === true;
    const paths = resolveProjectMediaPaths(rawProjectId);
    const folder = sanitizeFolderPath(rawFolder);
    if (!folder) {
      res.status(400).json({ error: "Cannot delete the root assets folder." });
      return;
    }
    const folderAbsPath = resolveContainedFolderPath(paths, folder);
    const existingAssets = await readAssetsManifest(paths);
    const assetsInFolder = existingAssets.filter((asset) => isAssetInsideFolder(asset, folder));
    if (assetsInFolder.length > 0 && !deleteFiles) {
      res.status(409).json({
        error: `Folder "${folder}" contains ${assetsInFolder.length} file(s). Enable delete files to remove it.`
      });
      return;
    }
    if (assetsInFolder.length > 0) {
      const remaining = existingAssets.filter((asset) => !isAssetInsideFolder(asset, folder));
      await writeAssetsManifest(paths, remaining);
    }
    if (fs3.existsSync(folderAbsPath)) {
      await fsp2.rm(folderAbsPath, { recursive: true, force: true });
    }
    const folders = await listMediaFolders(paths);
    res.json({
      deleted: true,
      folder,
      removedAssetIds: assetsInFolder.map((a) => a.id),
      folders
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to delete folder." });
  }
});
mediaRouter.post("/import", handleMultipart, async (req, res) => {
  const uploadedFiles = req.files ?? [];
  try {
    const body = req.body;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = req.query.folder ?? body?.folder;
    const paths = resolveProjectMediaPaths(rawProjectId);
    ensureProjectAssetDirs(paths);
    const targetFolder = await ensureMediaFolder(paths, sanitizeFolderPath(rawFolder));
    const targetDir = resolveContainedFolderPath(paths, targetFolder);
    const relPrefix = targetFolder ? `assets/${targetFolder}` : "assets";
    const existingAssets = await readAssetsManifest(paths);
    const importedAssets = [];
    for (const file of uploadedFiles) {
      const assetType = getMediaAssetTypeFromFilename(file.originalname);
      if (!assetType) {
        await fsp2.unlink(file.path).catch(() => void 0);
        continue;
      }
      const sanitized = sanitizeAssetFilename(file.originalname);
      const { filename, absolutePath } = allocateUniqueAssetPath(targetDir, sanitized);
      await copyFileSafe(file.path, absolutePath);
      const stats = await fsp2.stat(absolutePath);
      const probe = await probeMediaFile(absolutePath, assetType);
      const asset = {
        id: crypto2.randomUUID(),
        name: path2.basename(file.originalname),
        type: assetType,
        relativePath: `${relPrefix}/${filename}`,
        folder: targetFolder,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
        sizeBytes: stats.size,
        importedAt: (/* @__PURE__ */ new Date()).toISOString(),
        missing: false
      };
      importedAssets.push(asset);
    }
    const rawPaths = Array.isArray(body?.paths) ? body.paths : Array.isArray(body?.sourcePaths) ? body.sourcePaths : [];
    for (const rawSource of rawPaths) {
      if (typeof rawSource !== "string" || rawSource.trim() === "" || rawSource.includes("\0")) {
        throw new Error("Invalid source file path.");
      }
      const resolvedSource = path2.resolve(rawSource.trim());
      const assetType = getMediaAssetTypeFromFilename(resolvedSource);
      if (!assetType) {
        throw new Error(`Unsupported media file type: ${path2.basename(resolvedSource)}`);
      }
      const sourceStats = await fsp2.stat(resolvedSource).catch(() => null);
      if (!sourceStats || !sourceStats.isFile()) {
        throw new Error(`Source file not found: ${resolvedSource}`);
      }
      const sanitized = sanitizeAssetFilename(path2.basename(resolvedSource));
      const { filename, absolutePath } = allocateUniqueAssetPath(targetDir, sanitized);
      await fsp2.copyFile(resolvedSource, absolutePath);
      const probe = await probeMediaFile(absolutePath, assetType);
      const asset = {
        id: crypto2.randomUUID(),
        name: path2.basename(resolvedSource),
        type: assetType,
        relativePath: `${relPrefix}/${filename}`,
        folder: targetFolder,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
        sizeBytes: sourceStats.size,
        importedAt: (/* @__PURE__ */ new Date()).toISOString(),
        missing: false
      };
      importedAssets.push(asset);
    }
    if (importedAssets.length === 0) {
      res.status(400).json({ error: "No valid media files or source paths provided." });
      return;
    }
    const updated = [...existingAssets, ...importedAssets];
    await writeAssetsManifest(paths, updated);
    const folders = await listMediaFolders(paths);
    res.status(201).json({
      projectId: paths.projectId,
      assets: importedAssets,
      folders
    });
  } catch (err) {
    for (const file of uploadedFiles) {
      await fsp2.unlink(file.path).catch(() => void 0);
    }
    res.status(400).json({ error: err instanceof Error ? err.message : "Media import failed." });
  }
});
mediaRouter.delete("/:id", async (req, res) => {
  try {
    const rawProjectId = req.query.projectId ?? req.body?.projectId;
    const paths = resolveProjectMediaPaths(rawProjectId);
    const assetId = req.params.id;
    const deleteFile = req.query.deleteFile === "true" || req.body?.deleteFile === true;
    const existingAssets = await readAssetsManifest(paths);
    const target = existingAssets.find((item) => item.id === assetId);
    if (!target) {
      res.status(404).json({ error: `Media asset "${assetId}" not found.` });
      return;
    }
    const remaining = existingAssets.filter((item) => item.id !== assetId);
    await writeAssetsManifest(paths, remaining);
    let fileDeleted = false;
    if (deleteFile) {
      const resolvedFile = resolveContainedAssetPath(paths, target.relativePath);
      if (resolvedFile && fs3.existsSync(resolvedFile)) {
        await fsp2.unlink(resolvedFile);
        fileDeleted = true;
      }
    }
    res.json({
      deleted: true,
      id: assetId,
      fileDeleted
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to delete asset." });
  }
});

// server/routes/motions.ts
import fs5 from "node:fs";
import fsp4 from "node:fs/promises";
import os3 from "node:os";
import path4 from "node:path";
import { Router as Router2 } from "express";
import multer2 from "multer";

// server/services/motionStore.ts
import fs4 from "node:fs";
import fsp3 from "node:fs/promises";
import os2 from "node:os";
import path3 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import AdmZip from "adm-zip";
import esbuild from "esbuild";

// src/types/motion.ts
import { z as z2 } from "zod";
var MOTION_CONFIG_FIELD_TYPES = [
  "text",
  "number",
  "color",
  "select",
  "boolean",
  "file"
];
var motionConfigFieldSchema = z2.object({
  key: z2.string().trim().min(1),
  label: z2.string().trim().min(1),
  type: z2.enum(MOTION_CONFIG_FIELD_TYPES),
  default: z2.union([z2.string(), z2.number(), z2.boolean()]),
  options: z2.array(
    z2.union([
      z2.string(),
      z2.object({
        label: z2.string(),
        value: z2.string()
      })
    ])
  ).optional(),
  min: z2.number().optional(),
  max: z2.number().optional(),
  step: z2.number().optional()
});
var motionConfigJsonSchema = z2.object({
  id: z2.string().trim().regex(/^[a-zA-Z0-9_-]{1,64}$/, "Motion id must be 1-64 alphanumeric, dash, or underscore characters."),
  name: z2.string().trim().min(1).max(80),
  description: z2.string().trim().max(300).default(""),
  category: z2.string().trim().min(1).max(40).default("Custom"),
  defaultDurationInFrames: z2.number().int().min(1).max(18e3).default(90),
  componentPath: z2.string().trim().min(1).default("index.tsx"),
  configSchema: z2.array(motionConfigFieldSchema).default([]),
  assets: z2.array(z2.string()).optional(),
  hasAudio: z2.boolean().optional()
});

// server/services/motionStore.ts
var __filename2 = fileURLToPath2(import.meta.url);
var __dirname2 = path3.dirname(__filename2);
var ROOT_DIR2 = path3.resolve(__dirname2, "..", "..");
var MOTIONS_ROOT_DIR = path3.resolve(ROOT_DIR2, "motions");
var CUSTOM_MOTIONS_DIR = path3.resolve(MOTIONS_ROOT_DIR, "custom");
var BUILTIN_MOTIONS_DIR = path3.resolve(ROOT_DIR2, "src", "motions", "built-in");
var MOTION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
function sanitizeMotionId(raw) {
  if (typeof raw !== "string" || !MOTION_ID_PATTERN.test(raw.trim())) {
    throw new Error("Invalid motion id. Use 1-64 alphanumeric, dash, or underscore characters.");
  }
  return raw.trim();
}
function resolveCustomMotionDir(rawId) {
  const id = sanitizeMotionId(rawId);
  const motionDir = path3.resolve(CUSTOM_MOTIONS_DIR, id);
  if (!motionDir.startsWith(CUSTOM_MOTIONS_DIR + path3.sep)) {
    throw new Error("Resolved motion path escapes motions/custom directory.");
  }
  return { id, motionDir };
}
function detectComponentExport(code) {
  const hasDefaultExport = /export\s+default\b/.test(code);
  const hasNamedComponentExport = /export\s+(?:const|function|class)\s+[A-Z][A-Za-z0-9_]*\b/.test(code);
  return hasDefaultExport || hasNamedComponentExport;
}
async function validateTsxMotionCode(code) {
  if (typeof code !== "string" || code.trim() === "") {
    return {
      valid: false,
      error: "Motion TSX code cannot be empty.",
      hasComponentExport: false
    };
  }
  try {
    await esbuild.transform(code, {
      loader: "tsx",
      jsx: "automatic",
      format: "esm",
      target: "es2022"
    });
  } catch (err) {
    const failure = err;
    const first = failure.errors?.[0];
    return {
      valid: false,
      error: first?.text ?? failure.message ?? "TSX syntax error.",
      line: first?.location?.line,
      column: first?.location?.column,
      hasComponentExport: false
    };
  }
  const hasComponentExport = detectComponentExport(code);
  if (!hasComponentExport) {
    return {
      valid: false,
      error: "Motion TSX must export a default or PascalCase React component.",
      hasComponentExport: false
    };
  }
  return {
    valid: true,
    hasComponentExport: true
  };
}
async function validateMotionDirectory(folderDir, expectedId) {
  const configPath = path3.resolve(folderDir, "config.json");
  if (!configPath.startsWith(folderDir + path3.sep) || !fs4.existsSync(configPath)) {
    throw new Error("Missing required config.json in motion package.");
  }
  const rawConfig = await fsp3.readFile(configPath, "utf-8");
  let parsedJson;
  try {
    parsedJson = JSON.parse(rawConfig);
  } catch {
    throw new Error("config.json contains invalid JSON.");
  }
  const parsedConfig = motionConfigJsonSchema.safeParse(parsedJson);
  if (!parsedConfig.success) {
    const msg = parsedConfig.error.issues[0]?.message ?? "Invalid config.json schema.";
    throw new Error(msg);
  }
  const cfg = parsedConfig.data;
  if (expectedId && cfg.id !== expectedId) {
    throw new Error(`Folder name "${expectedId}" must match config.json id "${cfg.id}".`);
  }
  const componentFile = path3.resolve(folderDir, cfg.componentPath);
  if (!componentFile.startsWith(folderDir + path3.sep) || !fs4.existsSync(componentFile)) {
    throw new Error(`Missing main TSX component "${cfg.componentPath}".`);
  }
  const tsxSource = await fsp3.readFile(componentFile, "utf-8");
  const tsxValidation = await validateTsxMotionCode(tsxSource);
  if (!tsxValidation.valid) {
    throw new Error(tsxValidation.error ?? "Invalid TSX component.");
  }
  const assets = cfg.assets ?? [];
  for (const relAsset of assets) {
    if (relAsset.includes("\0") || relAsset.includes("..") || path3.isAbsolute(relAsset)) {
      throw new Error(`Invalid asset path "${relAsset}".`);
    }
    const resolvedAsset = path3.resolve(folderDir, relAsset);
    if (!resolvedAsset.startsWith(folderDir + path3.sep) || !fs4.existsSync(resolvedAsset)) {
      throw new Error(`Declared asset "${relAsset}" does not exist.`);
    }
  }
  const stats = await fsp3.stat(componentFile);
  const cleanRelComponent = cfg.componentPath.replace(/\\/g, "/").replace(/^\.\//, "");
  return {
    id: cfg.id,
    name: cfg.name,
    description: cfg.description,
    category: cfg.category,
    defaultDurationInFrames: cfg.defaultDurationInFrames,
    componentPath: `/motions/custom/${encodeURIComponent(cfg.id)}/${cleanRelComponent}`,
    configSchema: cfg.configSchema,
    assets,
    isBuiltIn: false,
    hasAudio: cfg.hasAudio ?? false,
    updatedAt: stats.mtime.toISOString()
  };
}
async function scanCustomMotions() {
  fs4.mkdirSync(CUSTOM_MOTIONS_DIR, { recursive: true });
  const entries = await fsp3.readdir(CUSTOM_MOTIONS_DIR, { withFileTypes: true });
  const motions = [];
  const invalidFolders = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      invalidFolders.push({
        folder: entry.name,
        reason: "Ignored loose file: motion packages must be validated folders with config.json and index.tsx."
      });
      continue;
    }
    const folderPath = path3.resolve(CUSTOM_MOTIONS_DIR, entry.name);
    if (!folderPath.startsWith(CUSTOM_MOTIONS_DIR + path3.sep)) continue;
    try {
      const def = await validateMotionDirectory(folderPath, entry.name);
      motions.push(def);
    } catch (err) {
      invalidFolders.push({
        folder: entry.name,
        reason: err instanceof Error ? err.message : "Validation failed."
      });
    }
  }
  return { motions, invalidFolders };
}
async function importSingleTsxMotion(options) {
  const tsxCheck = await validateTsxMotionCode(options.code);
  if (!tsxCheck.valid) {
    throw new Error(tsxCheck.error ?? "TSX validation failed.");
  }
  const rawStem = options.filename ? path3.basename(options.filename, path3.extname(options.filename)) : "CustomMotion";
  const normalizedId = sanitizeMotionId(
    (options.id ?? rawStem).replace(/[^a-zA-Z0-9_-]+/g, "_")
  );
  const configCandidate = {
    id: normalizedId,
    name: options.name?.trim() || normalizedId,
    description: options.description?.trim() || "Imported custom TSX motion.",
    category: options.category?.trim() || "Custom",
    defaultDurationInFrames: options.defaultDurationInFrames ?? 90,
    componentPath: "index.tsx",
    configSchema: options.configSchema ?? []
  };
  const parsedConfig = motionConfigJsonSchema.safeParse(configCandidate);
  if (!parsedConfig.success) {
    throw new Error(parsedConfig.error.issues[0]?.message ?? "Invalid motion config.");
  }
  const { motionDir } = resolveCustomMotionDir(normalizedId);
  fs4.mkdirSync(motionDir, { recursive: true });
  await fsp3.writeFile(path3.resolve(motionDir, "index.tsx"), options.code, "utf-8");
  await fsp3.writeFile(
    path3.resolve(motionDir, "config.json"),
    JSON.stringify(parsedConfig.data, null, 2),
    "utf-8"
  );
  return validateMotionDirectory(motionDir, normalizedId);
}
function normalizeRelativeZipOrFolderPath(rawPath) {
  const clean = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean || clean.includes("\0") || clean.split("/").some((seg) => seg === "..")) {
    throw new Error(`Unsafe relative path in motion package: "${rawPath}"`);
  }
  return clean;
}
function stripSingleRootWrapper(paths) {
  if (paths.length === 0) return paths;
  const firstSegments = paths.map((p) => p.split("/")[0]);
  const allHaveSlash = paths.every((p) => p.includes("/"));
  const singleRoot = allHaveSlash && firstSegments.every((seg) => seg === firstSegments[0]);
  if (!singleRoot) return paths;
  const prefixLen = firstSegments[0].length + 1;
  return paths.map((p) => p.slice(prefixLen));
}
async function importFolderFilesMotion(files) {
  if (files.length === 0) {
    throw new Error("No files provided in motion folder.");
  }
  const normalized = files.map((f) => normalizeRelativeZipOrFolderPath(f.relativePath));
  const stripped = stripSingleRootWrapper(normalized);
  const stagingDir = await fsp3.mkdtemp(path3.join(os2.tmpdir(), "avg-motion-stage-"));
  try {
    for (let i = 0; i < files.length; i += 1) {
      const rel = stripped[i];
      if (!rel) continue;
      const dest = path3.resolve(stagingDir, rel);
      if (!dest.startsWith(stagingDir + path3.sep)) {
        throw new Error(`Path escapes staging directory: "${rel}"`);
      }
      fs4.mkdirSync(path3.dirname(dest), { recursive: true });
      await fsp3.copyFile(files[i].tempPath, dest);
    }
    const validated = await validateMotionDirectory(stagingDir);
    const { motionDir } = resolveCustomMotionDir(validated.id);
    await fsp3.rm(motionDir, { recursive: true, force: true });
    fs4.mkdirSync(CUSTOM_MOTIONS_DIR, { recursive: true });
    await fsp3.cp(stagingDir, motionDir, { recursive: true });
    return validateMotionDirectory(motionDir, validated.id);
  } finally {
    await fsp3.rm(stagingDir, { recursive: true, force: true }).catch(() => void 0);
  }
}
async function importZipMotionPackage(zipFilePath) {
  const zip = new AdmZip(zipFilePath);
  const entries = zip.getEntries().filter((entry) => !entry.isDirectory);
  if (entries.length === 0) {
    throw new Error("Motion ZIP archive is empty.");
  }
  const normalizedNames = entries.map(
    (entry) => normalizeRelativeZipOrFolderPath(entry.entryName)
  );
  const strippedNames = stripSingleRootWrapper(normalizedNames);
  const stagingDir = await fsp3.mkdtemp(path3.join(os2.tmpdir(), "avg-motion-zip-"));
  try {
    for (let i = 0; i < entries.length; i += 1) {
      const rel = strippedNames[i];
      if (!rel) continue;
      const dest = path3.resolve(stagingDir, rel);
      if (!dest.startsWith(stagingDir + path3.sep)) {
        throw new Error(`Blocked unsafe ZIP entry path: "${entries[i].entryName}"`);
      }
      fs4.mkdirSync(path3.dirname(dest), { recursive: true });
      await fsp3.writeFile(dest, entries[i].getData());
    }
    const validated = await validateMotionDirectory(stagingDir);
    const { motionDir } = resolveCustomMotionDir(validated.id);
    await fsp3.rm(motionDir, { recursive: true, force: true });
    fs4.mkdirSync(CUSTOM_MOTIONS_DIR, { recursive: true });
    await fsp3.cp(stagingDir, motionDir, { recursive: true });
    return validateMotionDirectory(motionDir, validated.id);
  } finally {
    await fsp3.rm(stagingDir, { recursive: true, force: true }).catch(() => void 0);
  }
}
async function readMotionSourceCode(rawId) {
  const id = sanitizeMotionId(rawId);
  const customDir = path3.resolve(CUSTOM_MOTIONS_DIR, id);
  if (customDir.startsWith(CUSTOM_MOTIONS_DIR + path3.sep) && fs4.existsSync(customDir)) {
    await validateMotionDirectory(customDir, id);
    const configRaw = await fsp3.readFile(path3.resolve(customDir, "config.json"), "utf-8");
    const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
    const tsxPath = path3.resolve(customDir, parsedConfig.componentPath);
    if (!tsxPath.startsWith(customDir + path3.sep)) {
      throw new Error("Resolved componentPath escapes custom motion directory.");
    }
    const code = await fsp3.readFile(tsxPath, "utf-8");
    return { id, code, isBuiltIn: false, config: parsedConfig };
  }
  const builtInDir = path3.resolve(BUILTIN_MOTIONS_DIR, id);
  if (builtInDir.startsWith(BUILTIN_MOTIONS_DIR + path3.sep) && fs4.existsSync(builtInDir)) {
    const configRaw = await fsp3.readFile(path3.resolve(builtInDir, "config.json"), "utf-8");
    const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
    const tsxPath = path3.resolve(builtInDir, parsedConfig.componentPath);
    if (!tsxPath.startsWith(builtInDir + path3.sep)) {
      throw new Error("Resolved componentPath escapes built-in motion directory.");
    }
    const code = await fsp3.readFile(tsxPath, "utf-8");
    return { id, code, isBuiltIn: true, config: parsedConfig };
  }
  throw new Error(`Motion "${id}" not found.`);
}
async function saveCustomMotionSourceCode(rawId, code) {
  const { id, motionDir } = resolveCustomMotionDir(rawId);
  if (!fs4.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }
  const tsxCheck = await validateTsxMotionCode(code);
  if (!tsxCheck.valid) {
    throw new Error(tsxCheck.error ?? "TSX syntax validation failed.");
  }
  const configRaw = await fsp3.readFile(path3.resolve(motionDir, "config.json"), "utf-8");
  const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
  const tsxPath = path3.resolve(motionDir, parsedConfig.componentPath);
  if (!tsxPath.startsWith(motionDir + path3.sep)) {
    throw new Error("Resolved componentPath escapes custom motion directory.");
  }
  await fsp3.writeFile(tsxPath, code, "utf-8");
  return validateMotionDirectory(motionDir, id);
}
async function deleteCustomMotion(rawId) {
  const { id, motionDir } = resolveCustomMotionDir(rawId);
  if (!fs4.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }
  await fsp3.rm(motionDir, { recursive: true, force: true });
}
var cachedRuntimeShims = null;
async function getRuntimeShims() {
  if (cachedRuntimeShims) return cachedRuntimeShims;
  const buildShim = (key, mod) => {
    const names = Object.keys(mod).filter(
      (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && name !== "default" && name !== "module.exports"
    );
    const exportStatements = names.length > 0 ? `export const { ${names.join(", ")} } = rt;` : "";
    return `const rt = globalThis.__STUDIO_MOTION_RUNTIME__?.${key};
if (!rt) { throw new Error('Studio motion runtime is not initialized.'); }
export default rt;
${exportStatements}
`;
  };
  const [reactMod, jsxMod, remotionMod] = await Promise.all([
    import("react"),
    import("react/jsx-runtime"),
    import("remotion")
  ]);
  cachedRuntimeShims = {
    react: buildShim("react", reactMod),
    jsxRuntime: buildShim("jsxRuntime", {
      jsx: jsxMod.jsx,
      jsxs: jsxMod.jsxs,
      jsxDEV: jsxMod.jsx ?? jsxMod.jsxs,
      Fragment: jsxMod.Fragment
    }),
    remotion: buildShim("remotion", remotionMod)
  };
  return cachedRuntimeShims;
}
async function compileCustomMotionBundle(rawId) {
  const { id, motionDir } = resolveCustomMotionDir(rawId);
  if (!fs4.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }
  const def = await validateMotionDirectory(motionDir, id);
  const relEntry = def.componentPath.replace(`/motions/custom/${encodeURIComponent(id)}/`, "");
  const entryFile = path3.resolve(motionDir, relEntry);
  if (!entryFile.startsWith(motionDir + path3.sep) || !fs4.existsSync(entryFile)) {
    throw new Error(`Motion entrypoint not found for "${id}".`);
  }
  const shims = await getRuntimeShims();
  const runtimePlugin = {
    name: "studio-motion-runtime-shim",
    setup(build) {
      build.onResolve(
        { filter: /^(react|react\/jsx-runtime|react\/jsx-dev-runtime|remotion)$/ },
        (args) => ({
          path: args.path,
          namespace: "studio-runtime-shim"
        })
      );
      build.onLoad({ filter: /.*/, namespace: "studio-runtime-shim" }, (args) => {
        const contents = args.path === "remotion" ? shims.remotion : args.path.startsWith("react/jsx") ? shims.jsxRuntime : shims.react;
        return {
          contents,
          loader: "js"
        };
      });
    }
  };
  const result = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    plugins: [runtimePlugin],
    loader: {
      ".wav": "dataurl",
      ".mp3": "dataurl",
      ".m4a": "dataurl",
      ".aac": "dataurl",
      ".png": "dataurl",
      ".jpg": "dataurl",
      ".jpeg": "dataurl",
      ".webp": "dataurl",
      ".gif": "dataurl",
      ".svg": "dataurl"
    }
  });
  const outFile = result.outputFiles?.[0];
  if (!outFile) {
    throw new Error(`Failed to bundle custom motion "${id}".`);
  }
  return outFile.text;
}

// server/routes/motions.ts
var motionUploadTempDir = path4.resolve(os3.tmpdir(), "autovideogenerator-motion-uploads");
fs5.mkdirSync(motionUploadTempDir, { recursive: true });
var upload2 = multer2({
  dest: motionUploadTempDir,
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 100
  }
});
function handleMotionMultipart(req, res, next) {
  const contentType = req.headers["content-type"] ?? "";
  if (!contentType.includes("multipart/form-data")) {
    next();
    return;
  }
  upload2.array("files", 100)(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Upload failed." });
      return;
    }
    next();
  });
}
var motionsRouter = Router2();
motionsRouter.get("/", async (_req, res) => {
  try {
    const result = await scanCustomMotions();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to scan motions." });
  }
});
motionsRouter.post("/validate", async (req, res) => {
  try {
    const code = req.body?.code;
    if (typeof code !== "string") {
      res.status(400).json({ valid: false, error: "Code must be a string." });
      return;
    }
    const result = await validateTsxMotionCode(code);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      valid: false,
      error: err instanceof Error ? err.message : "Validation failed."
    });
  }
});
motionsRouter.get("/:id/code", async (req, res) => {
  try {
    const result = await readMotionSourceCode(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : "Motion not found." });
  }
});
motionsRouter.put("/:id/code", async (req, res) => {
  try {
    const code = req.body?.code;
    if (typeof code !== "string") {
      res.status(400).json({ error: "Code must be a string." });
      return;
    }
    const definition = await saveCustomMotionSourceCode(req.params.id, code);
    res.json({ motion: definition });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to save motion code." });
  }
});
motionsRouter.get("/:id/bundle.mjs", async (req, res) => {
  try {
    const jsCode = await compileCustomMotionBundle(req.params.id);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(jsCode);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : "Failed to bundle motion." });
  }
});
motionsRouter.post("/import", handleMotionMultipart, async (req, res) => {
  const uploadedFiles = req.files ?? [];
  try {
    if (uploadedFiles.length === 0) {
      const body = req.body;
      if (body && typeof body.code === "string") {
        const motion2 = await importSingleTsxMotion({
          id: typeof body.id === "string" ? body.id : void 0,
          name: typeof body.name === "string" ? body.name : void 0,
          description: typeof body.description === "string" ? body.description : void 0,
          category: typeof body.category === "string" ? body.category : void 0,
          defaultDurationInFrames: typeof body.defaultDurationInFrames === "number" ? body.defaultDurationInFrames : void 0,
          configSchema: Array.isArray(body.configSchema) ? body.configSchema : void 0,
          code: body.code
        });
        res.status(201).json({ motion: motion2 });
        return;
      }
      res.status(400).json({ error: "Provide a .tsx file, motion folder, .zip package, or TSX code payload." });
      return;
    }
    if (uploadedFiles.length === 1 && path4.extname(uploadedFiles[0].originalname).toLowerCase() === ".zip") {
      const motion2 = await importZipMotionPackage(uploadedFiles[0].path);
      res.status(201).json({ motion: motion2 });
      return;
    }
    if (uploadedFiles.length === 1 && path4.extname(uploadedFiles[0].originalname).toLowerCase() === ".tsx") {
      const code = await fsp4.readFile(uploadedFiles[0].path, "utf-8");
      const body = req.body ?? {};
      const motion2 = await importSingleTsxMotion({
        id: typeof body.id === "string" ? body.id : void 0,
        name: typeof body.name === "string" ? body.name : void 0,
        description: typeof body.description === "string" ? body.description : void 0,
        category: typeof body.category === "string" ? body.category : void 0,
        code,
        filename: uploadedFiles[0].originalname
      });
      res.status(201).json({ motion: motion2 });
      return;
    }
    const rawRelativePaths = req.body?.relativePaths;
    let parsedRelPaths = [];
    if (typeof rawRelativePaths === "string") {
      const parsed = JSON.parse(rawRelativePaths);
      if (Array.isArray(parsed)) parsedRelPaths = parsed.map(String);
    } else if (Array.isArray(rawRelativePaths)) {
      parsedRelPaths = rawRelativePaths.map(String);
    }
    const folderFiles = uploadedFiles.map((file, index) => ({
      relativePath: parsedRelPaths[index] || file.originalname,
      tempPath: file.path
    }));
    const motion = await importFolderFilesMotion(folderFiles);
    res.status(201).json({ motion });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Motion import failed." });
  } finally {
    for (const file of uploadedFiles) {
      await fsp4.unlink(file.path).catch(() => void 0);
    }
  }
});
motionsRouter.delete("/:id", async (req, res) => {
  try {
    await deleteCustomMotion(req.params.id);
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Failed to delete motion." });
  }
});

// server/routes/projects.ts
import { Router as Router3 } from "express";

// server/services/projectStore.ts
import fs6 from "node:fs";
import fsp5 from "node:fs/promises";
import path5 from "node:path";

// src/types/projectFile.ts
import { z as z5 } from "zod";

// src/types/project.ts
import { z as z4 } from "zod";

// src/presets/brand.ts
import { z as z3 } from "zod";

// src/presets/types.ts
var PRESET_EASINGS = [
  "linear",
  "easeIn",
  "easeOut",
  "easeInOut",
  "smooth",
  "easeOutCubic",
  "easeInOutCubic",
  "bounce",
  "overshoot",
  "spring",
  "cubicBezier"
];

// src/presets/brand.ts
var DEFAULT_MOTION_BRAND = {
  enabled: false,
  primaryColor: "#1b1228",
  secondaryColor: "#a490c2",
  accentColor: "#6366f1",
  headingFont: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
  bodyFont: "Inter, system-ui, -apple-system, sans-serif",
  cornerRadius: 14,
  defaultEasing: "smooth",
  motionIntensity: 1
};
var hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
var motionBrandSchema = z3.object({
  enabled: z3.boolean().default(false),
  primaryColor: z3.string().regex(hexColorRegex, "Invalid primary brand color."),
  secondaryColor: z3.string().regex(hexColorRegex, "Invalid secondary brand color."),
  accentColor: z3.string().regex(hexColorRegex, "Invalid accent brand color."),
  headingFont: z3.string().min(1).max(200),
  bodyFont: z3.string().min(1).max(200),
  cornerRadius: z3.number().finite().min(0).max(48),
  defaultEasing: z3.enum(PRESET_EASINGS),
  motionIntensity: z3.number().finite().min(0.25).max(2)
});

// src/utils/timing.ts
function assertValidFps(fps) {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Invalid FPS: ${fps}. Expected a positive finite number.`);
  }
  return Math.round(fps);
}
function framesToSeconds(frames, fps) {
  const safeFps = assertValidFps(fps);
  if (!Number.isFinite(frames) || frames < 0) {
    throw new Error(`Invalid frame count: ${frames}. Expected a non-negative finite number.`);
  }
  const integerFrames = Math.trunc(frames);
  return Number((integerFrames / safeFps).toFixed(4));
}

// src/types/project.ts
var FPS_OPTIONS = [24, 25, 30, 50, 60];
var OUTPUT_FORMATS = ["mp4", "webm", "mov"];
var QUALITY_PRESETS = ["draft", "standard", "high", "lossless"];
var DURATION_POLICIES = ["fixed", "fit-content"];
function isSafeMediaUrl(value) {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("blob:") || lower.startsWith("data:image/")) {
    return true;
  }
  return false;
}
var hexColorRegex2 = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
var projectSettingsSchema = z4.object({
  name: z4.string().trim().min(1, "Project name cannot be empty.").max(120, "Project name is too long."),
  width: z4.number().int("Width must be an integer.").min(1, "Width must be greater than 0.").max(7680, "Width cannot exceed 7680 px."),
  height: z4.number().int("Height must be an integer.").min(1, "Height must be greater than 0.").max(4320, "Height cannot exceed 4320 px."),
  fps: z4.union(
    [z4.literal(24), z4.literal(25), z4.literal(30), z4.literal(50), z4.literal(60)],
    { error: "FPS must be one of 24, 25, 30, 50, or 60." }
  ),
  durationInFrames: z4.number().int("Duration in frames must be an integer.").min(1, "Duration must be at least 1 frame."),
  durationSeconds: z4.number().finite("Duration must be finite.").positive("Duration must be greater than 0 seconds."),
  backgroundColor: z4.string().regex(hexColorRegex2, "Background color must be a valid hex value (e.g. #0b0e14)."),
  backgroundImage: z4.string().refine(isSafeMediaUrl, "Background image must be a valid http(s), relative, blob, or image data URL."),
  outputFormat: z4.enum(OUTPUT_FORMATS),
  quality: z4.enum(QUALITY_PRESETS),
  audioSampleRate: z4.union([z4.literal(44100), z4.literal(48e3)]),
  durationPolicy: z4.enum(DURATION_POLICIES),
  motionBrand: motionBrandSchema.optional()
});
var DEFAULT_PROJECT_SETTINGS = {
  name: "Untitled Project",
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 900,
  durationSeconds: framesToSeconds(900, 30),
  backgroundColor: "#0b0e14",
  backgroundImage: "",
  outputFormat: "mp4",
  quality: "high",
  audioSampleRate: 48e3,
  durationPolicy: "fixed",
  motionBrand: DEFAULT_MOTION_BRAND
};

// src/types/timeline.ts
var TRACK_TYPES = [
  "image",
  "video",
  "motion",
  "narration",
  "backgroundMusic",
  "sfx"
];
var PRIMARY_DURATION_TRACK_TYPES = [
  "image",
  "video",
  "narration"
];
var IMAGE_MOTION_TYPES = [
  "static",
  "zoomIn",
  "zoomOut",
  "zoomInRight",
  "zoomInLeft",
  "zoomInUp",
  "zoomInDown",
  "panLeft",
  "panRight",
  "panUp",
  "panDown",
  "custom"
];
var IMAGE_FIT_MODES = ["cover", "contain", "stretch", "custom"];
var MOTION_EASINGS = ["linear"];
function createDefaultTracks() {
  return [
    {
      id: "track-image",
      type: "image",
      name: "Image",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    },
    {
      id: "track-video",
      type: "video",
      name: "Video",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    },
    {
      id: "track-motion",
      type: "motion",
      name: "Motion",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    },
    {
      id: "track-narration",
      type: "narration",
      name: "Narration",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    },
    {
      id: "track-backgroundMusic",
      type: "backgroundMusic",
      name: "Music",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    },
    {
      id: "track-sfx",
      type: "sfx",
      name: "SFX",
      locked: false,
      muted: false,
      visible: true,
      clips: []
    }
  ];
}

// src/types/projectFile.ts
var CURRENT_PROJECT_SCHEMA_VERSION = 1;
var imageMotionParamsSchema = z5.object({
  intensity: z5.number().finite().optional(),
  easing: z5.preprocess(() => "linear", z5.enum(MOTION_EASINGS).optional()),
  startScale: z5.number().finite().optional(),
  endScale: z5.number().finite().optional(),
  startX: z5.number().finite().optional(),
  endX: z5.number().finite().optional(),
  startY: z5.number().finite().optional(),
  endY: z5.number().finite().optional()
});
var point2DSchema = z5.object({
  x: z5.number().finite(),
  y: z5.number().finite()
});
var baseClipSchema = z5.object({
  id: z5.string().min(1),
  trackId: z5.string().min(1),
  startFrame: z5.number().int().min(0),
  endFrame: z5.number().int().min(1)
});
var imageClipSchema = baseClipSchema.extend({
  kind: z5.literal("image"),
  assetId: z5.string().min(1),
  fitMode: z5.enum(IMAGE_FIT_MODES),
  motionType: z5.enum(IMAGE_MOTION_TYPES),
  motionParams: imageMotionParamsSchema,
  position: point2DSchema,
  scale: z5.number().finite().positive()
});
var videoClipSchema = baseClipSchema.extend({
  kind: z5.literal("video"),
  assetId: z5.string().min(1),
  fitMode: z5.enum(IMAGE_FIT_MODES),
  position: point2DSchema,
  scale: z5.number().finite().positive(),
  volume: z5.number().finite().min(0).max(2),
  muted: z5.boolean(),
  fadeInFrames: z5.number().int().min(0),
  fadeOutFrames: z5.number().int().min(0),
  offsetFrames: z5.number().int().min(0)
});
var motionPropValueSchema = z5.union([z5.string(), z5.number().finite(), z5.boolean()]);
var transitionMetadataSchema = z5.object({
  durationInFrames: z5.number().int().min(1),
  alignment: z5.enum(["center", "start", "end"]),
  targetTrackId: z5.string().min(1).optional(),
  boundaryFrame: z5.number().int().min(0).optional()
});
var motionClipSchema = baseClipSchema.extend({
  kind: z5.literal("motion"),
  motionId: z5.string().min(1),
  props: z5.record(z5.string(), motionPropValueSchema),
  position: point2DSchema.optional(),
  scale: z5.number().finite().positive().optional(),
  presetId: z5.string().min(1).optional(),
  presetSchemaVersion: z5.number().int().min(1).optional(),
  presetParams: z5.record(z5.string(), z5.unknown()).optional(),
  isTransition: z5.boolean().optional(),
  transition: transitionMetadataSchema.optional()
});
var serializedUserPresetSchema = z5.object({
  id: z5.string().min(1),
  name: z5.string().min(1),
  category: z5.string().min(1),
  subcategory: z5.string().optional(),
  tags: z5.array(z5.string()).optional(),
  description: z5.string().default(""),
  sourcePresetId: z5.string().min(1),
  schemaVersion: z5.number().int().min(1).default(1),
  defaultDurationInFrames: z5.number().int().min(1),
  defaultValues: z5.record(z5.string(), z5.unknown()),
  thumbnailDataUrl: z5.string().optional(),
  createdAt: z5.string().min(1)
});
var audioClipSchema = baseClipSchema.extend({
  kind: z5.literal("audio"),
  assetId: z5.string().min(1),
  volume: z5.number().finite().min(0).max(2),
  fadeInFrames: z5.number().int().min(0),
  fadeOutFrames: z5.number().int().min(0),
  offsetFrames: z5.number().int().min(0),
  muted: z5.boolean()
});
var timelineClipSchema = z5.discriminatedUnion("kind", [
  imageClipSchema,
  videoClipSchema,
  motionClipSchema,
  audioClipSchema
]).refine((clip) => clip.endFrame > clip.startFrame, {
  message: "Clip endFrame must be strictly greater than startFrame."
});
var timelineTrackSchema = z5.object({
  id: z5.string().min(1),
  type: z5.enum(TRACK_TYPES),
  name: z5.string().min(1),
  locked: z5.boolean(),
  muted: z5.boolean(),
  visible: z5.boolean(),
  clips: z5.array(timelineClipSchema)
});
var timelineStateSchema = z5.object({
  currentFrame: z5.number().int().min(0).default(0),
  zoomPercent: z5.number().finite().min(25).max(400).default(100),
  snapToFrames: z5.boolean().default(true),
  smartMotionEnabled: z5.boolean().default(true),
  selectedClipIds: z5.array(z5.string()).default([])
});
var motionReferenceSchema = z5.object({
  id: z5.string().min(1),
  name: z5.string().min(1),
  isBuiltIn: z5.boolean().default(false),
  componentPath: z5.string().min(1),
  hasAudio: z5.boolean().optional(),
  assets: z5.array(z5.string()).optional()
});
var projectIdSchema = z5.string().trim().regex(/^[a-zA-Z0-9_-]{1,64}$/, "Project ID must use 1-64 alphanumeric, dash, or underscore characters.");
var projectFileSchema = z5.object({
  schemaVersion: z5.literal(CURRENT_PROJECT_SCHEMA_VERSION),
  projectId: projectIdSchema,
  createdAt: z5.string().min(1),
  updatedAt: z5.string().min(1),
  settings: projectSettingsSchema,
  assets: z5.array(mediaAssetSchema),
  tracks: z5.array(timelineTrackSchema),
  motionsUsed: z5.array(motionReferenceSchema).default([]),
  userPresets: z5.array(serializedUserPresetSchema).optional(),
  timelineState: timelineStateSchema
});
function parseProjectFile(raw) {
  const parsed = projectFileSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const pathLabel = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return {
      ok: false,
      error: first ? `${pathLabel}${first.message}` : "Invalid project file schema."
    };
  }
  return {
    ok: true,
    data: parsed.data
  };
}

// server/services/projectStore.ts
function resolveProjectFilePath(projectDir) {
  const filePath = path5.resolve(projectDir, "project.json");
  if (!filePath.startsWith(projectDir + path5.sep)) {
    throw new Error("Resolved project.json path escapes project directory.");
  }
  return filePath;
}
function hydrateAssetsWithDiskCheck(paths, projectAssets, manifestAssets) {
  const manifestById = new Map(manifestAssets.map((a) => [a.id, a]));
  const seenIds = /* @__PURE__ */ new Set();
  const hydrated = [];
  for (const asset of projectAssets) {
    seenIds.add(asset.id);
    const resolved = resolveContainedAssetPath(paths, asset.relativePath);
    const exists = resolved ? fs6.existsSync(resolved) : false;
    hydrated.push({
      ...asset,
      missing: !exists
    });
  }
  for (const extra of manifestAssets) {
    if (seenIds.has(extra.id)) continue;
    const resolved = resolveContainedAssetPath(paths, extra.relativePath);
    const exists = resolved ? fs6.existsSync(resolved) : false;
    hydrated.push({
      ...extra,
      missing: !exists
    });
  }
  for (const item of hydrated) {
    const m = manifestById.get(item.id);
    if (m && m.missing && item.missing === void 0) {
      item.missing = m.missing;
    }
  }
  const missingAssets = hydrated.filter((a) => a.missing);
  return { assets: hydrated, missingAssets };
}
async function listProjects() {
  fs6.mkdirSync(PROJECTS_ROOT_DIR, { recursive: true });
  const entries = await fsp5.readdir(PROJECTS_ROOT_DIR, { withFileTypes: true });
  const summaries = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let projectId;
    try {
      projectId = sanitizeProjectId(entry.name);
    } catch {
      continue;
    }
    const paths = resolveProjectMediaPaths(projectId);
    const projectJsonPath = resolveProjectFilePath(paths.projectDir);
    const hasProjectFile = fs6.existsSync(projectJsonPath);
    const manifestAssets = await readAssetsManifest(paths).catch(() => []);
    if (hasProjectFile) {
      try {
        const rawText = await fsp5.readFile(projectJsonPath, "utf-8");
        const parsed = parseProjectFile(JSON.parse(rawText));
        if (parsed.ok && parsed.data) {
          const { assets, missingAssets } = hydrateAssetsWithDiskCheck(
            paths,
            parsed.data.assets,
            manifestAssets
          );
          const clipCount = parsed.data.tracks.reduce(
            (sum, track) => sum + track.clips.length,
            0
          );
          summaries.push({
            projectId,
            name: parsed.data.settings.name,
            updatedAt: parsed.data.updatedAt,
            createdAt: parsed.data.createdAt,
            width: parsed.data.settings.width,
            height: parsed.data.settings.height,
            fps: parsed.data.settings.fps,
            durationInFrames: parsed.data.settings.durationInFrames,
            assetCount: assets.length,
            missingAssetCount: missingAssets.length,
            clipCount,
            hasProjectFile: true
          });
          continue;
        }
      } catch {
      }
    }
    const stats = await fsp5.stat(paths.projectDir);
    summaries.push({
      projectId,
      name: projectId,
      updatedAt: stats.mtime.toISOString(),
      createdAt: stats.birthtime.toISOString(),
      width: DEFAULT_PROJECT_SETTINGS.width,
      height: DEFAULT_PROJECT_SETTINGS.height,
      fps: DEFAULT_PROJECT_SETTINGS.fps,
      durationInFrames: DEFAULT_PROJECT_SETTINGS.durationInFrames,
      assetCount: manifestAssets.length,
      missingAssetCount: manifestAssets.filter((a) => a.missing).length,
      clipCount: 0,
      hasProjectFile: false
    });
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
async function readProject(rawProjectId) {
  const paths = resolveProjectMediaPaths(rawProjectId);
  if (!fs6.existsSync(paths.projectDir)) {
    throw new Error(`Project "${paths.projectId}" does not exist.`);
  }
  const projectJsonPath = resolveProjectFilePath(paths.projectDir);
  const manifestAssets = await readAssetsManifest(paths);
  const warnings = [];
  let projectData;
  if (fs6.existsSync(projectJsonPath)) {
    const rawText = await fsp5.readFile(projectJsonPath, "utf-8");
    let parsedJson;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error(`Project file for "${paths.projectId}" contains invalid JSON.`);
    }
    const validated = parseProjectFile(parsedJson);
    if (!validated.ok || !validated.data) {
      throw new Error(validated.error ?? `Project "${paths.projectId}" failed schema validation.`);
    }
    projectData = validated.data;
  } else {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    projectData = {
      schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
      projectId: paths.projectId,
      createdAt: now,
      updatedAt: now,
      settings: {
        ...DEFAULT_PROJECT_SETTINGS,
        name: paths.projectId
      },
      assets: manifestAssets,
      tracks: createDefaultTracks(),
      motionsUsed: [],
      timelineState: {
        currentFrame: 0,
        zoomPercent: 100,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: []
      }
    };
    warnings.push(
      `Project "${paths.projectId}" had no project.json file yet; initialized from project assets.`
    );
  }
  const { assets, missingAssets } = hydrateAssetsWithDiskCheck(
    paths,
    projectData.assets,
    manifestAssets
  );
  for (const missing of missingAssets) {
    warnings.push(
      `Missing media asset "${missing.name}" (${missing.relativePath}).`
    );
  }
  return {
    project: {
      ...projectData,
      projectId: paths.projectId,
      assets
    },
    missingAssets,
    warnings
  };
}
async function saveProject(rawProjectId, candidate) {
  const paths = resolveProjectMediaPaths(rawProjectId);
  ensureProjectAssetDirs(paths);
  const parsed = projectFileSchema.safeParse(candidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const pathLabel = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new Error(first ? `${pathLabel}${first.message}` : "Invalid project payload.");
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const normalized = {
    ...parsed.data,
    projectId: paths.projectId,
    updatedAt: now,
    assets: parsed.data.assets.map(({ missing: _missing, ...rest }) => rest)
  };
  const projectJsonPath = resolveProjectFilePath(paths.projectDir);
  const tempPath = path5.resolve(paths.projectDir, `.project-${Date.now()}.tmp.json`);
  if (!tempPath.startsWith(paths.projectDir + path5.sep)) {
    throw new Error("Temporary project write path escaped project directory.");
  }
  await fsp5.writeFile(tempPath, JSON.stringify(normalized, null, 2), "utf-8");
  await fsp5.rename(tempPath, projectJsonPath);
  await writeAssetsManifest(paths, normalized.assets);
  return normalized;
}
async function duplicateOrSaveAsProject(options) {
  const sourcePaths = resolveProjectMediaPaths(options.sourceProjectId);
  const targetPaths = resolveProjectMediaPaths(options.targetProjectId);
  if (sourcePaths.projectId === targetPaths.projectId) {
    throw new Error("Target projectId must differ from the source projectId.");
  }
  if (fs6.existsSync(targetPaths.projectDir)) {
    throw new Error(`Project "${targetPaths.projectId}" already exists.`);
  }
  ensureProjectAssetDirs(targetPaths);
  try {
    if (fs6.existsSync(sourcePaths.assetsDir)) {
      const assetFiles = await fsp5.readdir(sourcePaths.assetsDir, { withFileTypes: true });
      for (const entry of assetFiles) {
        if (!entry.isFile()) continue;
        const srcFile = path5.resolve(sourcePaths.assetsDir, entry.name);
        const destFile = path5.resolve(targetPaths.assetsDir, entry.name);
        if (srcFile.startsWith(sourcePaths.assetsDir + path5.sep) && destFile.startsWith(targetPaths.assetsDir + path5.sep)) {
          await fsp5.copyFile(srcFile, destFile);
        }
      }
    }
    let baseProject;
    if (options.overrideProject !== void 0) {
      const parsed = parseProjectFile(options.overrideProject);
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error ?? "Invalid project payload for Save As.");
      }
      baseProject = parsed.data;
    } else {
      const loadedSource = await readProject(sourcePaths.projectId);
      baseProject = loadedSource.project;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const trimmedName = options.newName?.trim();
    const saved = await saveProject(targetPaths.projectId, {
      ...baseProject,
      projectId: targetPaths.projectId,
      createdAt: now,
      updatedAt: now,
      settings: {
        ...baseProject.settings,
        name: trimmedName || baseProject.settings.name
      }
    });
    return readProject(saved.projectId);
  } catch (err) {
    await fsp5.rm(targetPaths.projectDir, { recursive: true, force: true }).catch(() => void 0);
    throw err;
  }
}
async function deleteProject(rawProjectId) {
  const paths = resolveProjectMediaPaths(rawProjectId);
  if (!fs6.existsSync(paths.projectDir)) {
    throw new Error(`Project "${paths.projectId}" does not exist.`);
  }
  await fsp5.rm(paths.projectDir, { recursive: true, force: true });
}

// server/routes/projects.ts
var projectsRouter = Router3();
projectsRouter.get("/", async (_req, res) => {
  try {
    const projects = await listProjects();
    res.json({ projects });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to list projects."
    });
  }
});
projectsRouter.get("/:id", async (req, res) => {
  try {
    const loaded = await readProject(req.params.id);
    res.json(loaded);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to read project.";
    const status = message.includes("does not exist") ? 404 : 400;
    res.status(status).json({ error: message });
  }
});
projectsRouter.post("/", async (req, res) => {
  try {
    const body = req.body;
    const rawId = typeof body?.projectId === "string" ? body.projectId : body?.project?.projectId;
    if (typeof rawId !== "string" || !rawId.trim()) {
      res.status(400).json({ error: "projectId is required." });
      return;
    }
    const payload = body?.project ?? req.body;
    const saved = await saveProject(rawId, payload);
    res.status(201).json({ project: saved });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to save project."
    });
  }
});
projectsRouter.put("/:id", async (req, res) => {
  try {
    const body = req.body;
    const payload = body?.project ?? req.body;
    const saved = await saveProject(req.params.id, payload);
    res.json({ project: saved });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to save project."
    });
  }
});
projectsRouter.post("/:id/save-as", async (req, res) => {
  try {
    const body = req.body ?? {};
    if (typeof body.targetProjectId !== "string" || !body.targetProjectId.trim()) {
      res.status(400).json({ error: "targetProjectId is required." });
      return;
    }
    const result = await duplicateOrSaveAsProject({
      sourceProjectId: req.params.id,
      targetProjectId: body.targetProjectId,
      newName: typeof body.name === "string" ? body.name : void 0,
      overrideProject: body.project
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to save project as new copy."
    });
  }
});
projectsRouter.post("/:id/duplicate", async (req, res) => {
  try {
    const body = req.body ?? {};
    if (typeof body.targetProjectId !== "string" || !body.targetProjectId.trim()) {
      res.status(400).json({ error: "targetProjectId is required." });
      return;
    }
    const result = await duplicateOrSaveAsProject({
      sourceProjectId: req.params.id,
      targetProjectId: body.targetProjectId,
      newName: typeof body.name === "string" ? body.name : void 0
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Failed to duplicate project."
    });
  }
});
projectsRouter.delete("/:id", async (req, res) => {
  try {
    await deleteProject(req.params.id);
    res.json({ deleted: true, projectId: req.params.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete project.";
    const status = message.includes("does not exist") ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

// server/routes/render.ts
import fs8 from "node:fs";
import path7 from "node:path";
import { Router as Router4 } from "express";

// server/render/remotionRenderer.ts
import crypto3 from "node:crypto";
import { EventEmitter } from "node:events";
import fs7 from "node:fs";
import fsp6 from "node:fs/promises";
import http from "node:http";
import os4 from "node:os";
import path6 from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
import { bundle } from "@remotion/bundler";
import {
  ensureBrowser,
  makeCancelSignal,
  renderMedia,
  renderStill,
  selectComposition
} from "@remotion/renderer";
import cors from "cors";
import express from "express";

// src/motions/built-in/AnimatedCounter/config.json
var config_default = {
  id: "AnimatedCounter",
  name: "Animated Counter",
  description: "Tabular numeric metric counter with eased interpolation.",
  category: "Data",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  configSchema: [
    { key: "label", label: "Metric Label", type: "text", default: "Active Subscribers" },
    { key: "startValue", label: "Start Value", type: "number", default: 0 },
    { key: "endValue", label: "End Value", type: "number", default: 1e4 },
    { key: "prefix", label: "Prefix", type: "text", default: "" },
    { key: "suffix", label: "Suffix", type: "text", default: "+" },
    { key: "accentColor", label: "Number Color", type: "color", default: "#38bdf8" }
  ]
};

// src/motions/built-in/ChannelSubscribeBell/config.json
var config_default2 = {
  id: "ChannelSubscribeBell",
  name: "Channel Subscribe & Bell",
  description: "Channel card with avatar logo, name, and handle where a cursor clicks Subscribe, reveals the Notification Bell, and clicks it with synchronized chime audio.",
  category: "Social CTA",
  defaultDurationInFrames: 150,
  componentPath: "index.tsx",
  hasAudio: true,
  assets: ["assets/bell-chime.wav"],
  configSchema: [
    { key: "channelName", label: "Channel Name", type: "text", default: "AutoVideo Studio" },
    { key: "channelHandle", label: "Channel Address / Handle", type: "text", default: "@autovideostudio" },
    { key: "logoUrl", label: "Channel Logo Image", type: "file", default: "" },
    { key: "subscribeLabel", label: "Subscribe Label", type: "text", default: "Subscribe" },
    { key: "subscribedLabel", label: "Subscribed Label", type: "text", default: "Subscribed" },
    { key: "cardBgColor", label: "Card Background", type: "color", default: "#0f1117" },
    { key: "subscribeColor", label: "Subscribe Button Color", type: "color", default: "#ef4444" },
    { key: "bellColor", label: "Active Bell Color", type: "color", default: "#facc15" },
    { key: "textColor", label: "Text Color", type: "color", default: "#f8fafc" },
    { key: "enableSound", label: "Play Bell Sound", type: "boolean", default: true },
    { key: "soundVolume", label: "Sound Volume", type: "number", default: 0.7, min: 0, max: 1, step: 0.1 }
  ]
};

// src/motions/built-in/CommentAnimation/config.json
var config_default3 = {
  id: "CommentAnimation",
  name: "Comment Bubble",
  description: "Floating viewer comment card with progressive message reveal.",
  category: "Social CTA",
  defaultDurationInFrames: 120,
  componentPath: "index.tsx",
  configSchema: [
    { key: "author", label: "Author Handle", type: "text", default: "@viewer" },
    { key: "message", label: "Comment Text", type: "text", default: "Great breakdown! Drop part 2 next." },
    { key: "accentColor", label: "Accent Color", type: "color", default: "#3b82f6" },
    { key: "cardColor", label: "Card Color", type: "color", default: "#111827" }
  ]
};

// src/motions/built-in/FollowAnimation/config.json
var config_default4 = {
  id: "FollowAnimation",
  name: "Follow Pill",
  description: "Creator handle badge with animated Follow to Following transition.",
  category: "Social CTA",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  configSchema: [
    { key: "handle", label: "Creator Handle", type: "text", default: "@studio_creator" },
    { key: "actionText", label: "Action Text", type: "text", default: "Follow" },
    { key: "followedText", label: "Followed Text", type: "text", default: "Following" },
    { key: "accentColor", label: "Accent Color", type: "color", default: "#8b5cf6" }
  ]
};

// src/motions/built-in/LikeAnimation/config.json
var config_default5 = {
  id: "LikeAnimation",
  name: "Like Animation",
  description: "Heart pop-in and pulse reaction overlay.",
  category: "Social CTA",
  defaultDurationInFrames: 75,
  componentPath: "index.tsx",
  configSchema: [
    { key: "label", label: "Label", type: "text", default: "Liked" },
    { key: "heartColor", label: "Heart Color", type: "color", default: "#f43f5e" },
    { key: "backgroundColor", label: "Card Color", type: "color", default: "#18181b" },
    { key: "showCount", label: "Show +Count", type: "boolean", default: true },
    { key: "countValue", label: "Increment Value", type: "number", default: 1, min: 1, max: 999 }
  ]
};

// src/motions/built-in/LogoReveal/config.json
var config_default6 = {
  id: "LogoReveal",
  name: "Logo Reveal",
  description: "Centered brand mark and title reveal supporting optional custom logo asset.",
  category: "Branding",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  configSchema: [
    { key: "brandName", label: "Brand Name", type: "text", default: "AutoVideo Studio" },
    { key: "tagline", label: "Tagline", type: "text", default: "Motion Engine" },
    { key: "logoUrl", label: "Logo Image", type: "file", default: "" },
    { key: "accentColor", label: "Accent Color", type: "color", default: "#3b82f6" }
  ]
};

// src/motions/built-in/LowerThird/config.json
var config_default7 = {
  id: "LowerThird",
  name: "Lower Third",
  description: "Broadcast-style speaker name and role overlay.",
  category: "Editorial",
  defaultDurationInFrames: 120,
  componentPath: "index.tsx",
  configSchema: [
    { key: "title", label: "Speaker Name", type: "text", default: "Alex Rivera" },
    { key: "role", label: "Title / Role", type: "text", default: "Creative Director" },
    { key: "accentColor", label: "Accent Color", type: "color", default: "#3b82f6" },
    { key: "panelColor", label: "Panel Color", type: "color", default: "#0f172a" }
  ]
};

// src/motions/built-in/NotificationBell/config.json
var config_default8 = {
  id: "NotificationBell",
  name: "Notification Bell",
  description: "Animated notification bell swing with synchronized bell chime sound effect.",
  category: "Social CTA",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  hasAudio: true,
  assets: ["assets/bell-chime.wav"],
  configSchema: [
    { key: "badgeText", label: "Label Text", type: "text", default: "Notifications On" },
    { key: "bellColor", label: "Bell Color", type: "color", default: "#facc15" },
    { key: "accentColor", label: "Background Color", type: "color", default: "#18181b" },
    { key: "enableSound", label: "Play Bell Sound", type: "boolean", default: true },
    { key: "soundVolume", label: "Sound Volume", type: "number", default: 0.8, min: 0, max: 1, step: 0.1 }
  ]
};

// src/motions/built-in/ProgressBar/config.json
var config_default9 = {
  id: "ProgressBar",
  name: "Progress Bar",
  description: "Frame-locked timeline progress bar anchored to top or bottom edge.",
  category: "Utility",
  defaultDurationInFrames: 150,
  componentPath: "index.tsx",
  configSchema: [
    { key: "fillColor", label: "Fill Color", type: "color", default: "#3b82f6" },
    { key: "trackColor", label: "Track Color", type: "color", default: "#27272a" },
    { key: "heightPx", label: "Bar Height", type: "number", default: 10, min: 2, max: 48 },
    {
      key: "position",
      label: "Edge Position",
      type: "select",
      default: "bottom",
      options: ["bottom", "top"]
    },
    { key: "showPercent", label: "Show Percentage", type: "boolean", default: false }
  ]
};

// src/motions/built-in/SubscribeButton/config.json
var config_default10 = {
  id: "SubscribeButton",
  name: "Subscribe Button",
  description: "Animated call-to-action button that transitions from Subscribe to Subscribed.",
  category: "Social CTA",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  configSchema: [
    { key: "label", label: "Initial Label", type: "text", default: "Subscribe" },
    { key: "subscribedLabel", label: "Clicked Label", type: "text", default: "Subscribed" },
    { key: "accentColor", label: "Button Color", type: "color", default: "#ef4444" },
    { key: "textColor", label: "Text Color", type: "color", default: "#ffffff" },
    {
      key: "position",
      label: "Placement",
      type: "select",
      default: "bottom-center",
      options: ["bottom-center", "bottom-left", "bottom-right", "center"]
    }
  ]
};

// src/motions/built-in/TextReveal/config.json
var config_default11 = {
  id: "TextReveal",
  name: "Text Reveal",
  description: "Clean headline and subtitle reveal with slide-up or horizontal wipe.",
  category: "Typography",
  defaultDurationInFrames: 90,
  componentPath: "index.tsx",
  configSchema: [
    { key: "headline", label: "Headline", type: "text", default: "Key Takeaway" },
    { key: "subtitle", label: "Subtitle", type: "text", default: "Synchronized motion graphics overlay" },
    { key: "textColor", label: "Text Color", type: "color", default: "#f8fafc" },
    { key: "accentColor", label: "Bar Color", type: "color", default: "#3b82f6" },
    {
      key: "styleVariant",
      label: "Reveal Style",
      type: "select",
      default: "slide-up",
      options: ["slide-up", "wipe"]
    }
  ]
};

// src/motions/built-in/configs.ts
var BUILT_IN_MOTION_CONFIGS = [
  { folder: "AnimatedCounter", config: config_default },
  { folder: "ChannelSubscribeBell", config: config_default2 },
  { folder: "CommentAnimation", config: config_default3 },
  { folder: "FollowAnimation", config: config_default4 },
  { folder: "LikeAnimation", config: config_default5 },
  { folder: "LogoReveal", config: config_default6 },
  { folder: "LowerThird", config: config_default7 },
  { folder: "NotificationBell", config: config_default8 },
  { folder: "ProgressBar", config: config_default9 },
  { folder: "SubscribeButton", config: config_default10 },
  { folder: "TextReveal", config: config_default11 }
];

// src/utils/validation.ts
function computeCompositionDurationInFrames(settings, tracks) {
  const explicitDuration = Number.isFinite(settings.durationInFrames) && settings.durationInFrames >= 1 ? Math.trunc(settings.durationInFrames) : 1;
  if (settings.durationPolicy !== "fit-content") {
    return explicitDuration;
  }
  let maxPrimaryEnd = 0;
  for (const track of tracks) {
    if (!PRIMARY_DURATION_TRACK_TYPES.includes(track.type)) {
      continue;
    }
    for (const clip of track.clips) {
      if (Number.isInteger(clip.startFrame) && Number.isInteger(clip.endFrame) && clip.startFrame >= 0 && clip.endFrame > clip.startFrame) {
        maxPrimaryEnd = Math.max(maxPrimaryEnd, clip.endFrame);
      }
    }
  }
  return maxPrimaryEnd > 0 ? maxPrimaryEnd : explicitDuration;
}
function addClipIssue(clipIssuesById, issue) {
  if (!issue.clipId) return;
  if (!clipIssuesById[issue.clipId]) {
    clipIssuesById[issue.clipId] = [];
  }
  clipIssuesById[issue.clipId].push(issue);
}
function validateTimeline(settings, tracks, assets, motions) {
  const errors = [];
  const warnings = [];
  const clipIssuesById = {};
  const pushIssue = (issue) => {
    if (issue.severity === "error") {
      errors.push(issue);
    } else {
      warnings.push(issue);
    }
    addClipIssue(clipIssuesById, issue);
  };
  if (typeof settings.fps !== "number" || !Number.isFinite(settings.fps) || settings.fps <= 0 || !FPS_OPTIONS.includes(settings.fps)) {
    pushIssue({
      id: "fps-invalid",
      severity: "error",
      code: "INVALID_FPS",
      message: `Invalid FPS (${String(settings.fps)}). Must be one of ${FPS_OPTIONS.join(", ")}.`
    });
  }
  if (!Number.isFinite(settings.durationInFrames) || !Number.isInteger(settings.durationInFrames) || settings.durationInFrames < 1) {
    pushIssue({
      id: "comp-duration-invalid",
      severity: "error",
      code: "INVALID_COMPOSITION_DURATION",
      message: `Invalid composition duration (${String(settings.durationInFrames)} frames).`
    });
  }
  const compositionDurationInFrames = computeCompositionDurationInFrames(settings, tracks);
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const motionMap = new Map(motions.map((motion) => [motion.id, motion]));
  for (const track of tracks) {
    const validClipsForOverlap = [];
    for (const clip of track.clips) {
      if (!Number.isFinite(clip.startFrame) || !Number.isFinite(clip.endFrame) || !Number.isInteger(clip.startFrame) || !Number.isInteger(clip.endFrame)) {
        pushIssue({
          id: `${clip.id}-invalid-number`,
          severity: "error",
          code: "INVALID_NUMBER",
          message: `Clip "${clip.id}" on ${track.name} has non-integer or invalid frame numbers.`,
          trackId: track.id,
          clipId: clip.id
        });
        continue;
      }
      if (clip.startFrame < 0 || clip.endFrame < 0) {
        pushIssue({
          id: `${clip.id}-negative-frame`,
          severity: "error",
          code: "NEGATIVE_FRAME",
          message: `Clip on ${track.name} has negative frame bounds [${clip.startFrame}, ${clip.endFrame}).`,
          trackId: track.id,
          clipId: clip.id
        });
      }
      if (clip.endFrame === clip.startFrame) {
        pushIssue({
          id: `${clip.id}-zero-length`,
          severity: "error",
          code: "ZERO_LENGTH",
          message: `Clip on ${track.name} has zero length at frame ${clip.startFrame}.`,
          trackId: track.id,
          clipId: clip.id
        });
      } else if (clip.endFrame < clip.startFrame) {
        pushIssue({
          id: `${clip.id}-end-before-start`,
          severity: "error",
          code: "INVALID_RANGE",
          message: `Clip on ${track.name} has endFrame (${clip.endFrame}) <= startFrame (${clip.startFrame}).`,
          trackId: track.id,
          clipId: clip.id
        });
      }
      if (clip.startFrame >= compositionDurationInFrames || clip.endFrame > compositionDurationInFrames) {
        pushIssue({
          id: `${clip.id}-out-of-bounds`,
          severity: "warning",
          code: "OUT_OF_BOUNDS",
          message: `Clip on ${track.name} [${clip.startFrame}, ${clip.endFrame}) extends past composition end (${compositionDurationInFrames}f) and will be clipped without extending the composition.`,
          trackId: track.id,
          clipId: clip.id
        });
      }
      if (clip.kind === "motion") {
        if (clip.presetId) {
        } else {
          const motionDef = motionMap.get(clip.motionId);
          if (!motionDef) {
            pushIssue({
              id: `${clip.id}-missing-motion`,
              severity: "error",
              code: "MISSING_MOTION",
              message: `Motion "${clip.motionId}" is not registered in the Motion Library.`,
              trackId: track.id,
              clipId: clip.id
            });
          } else if (motionDef.hasAudio && motionDef.assets && motionDef.assets.length === 0) {
            pushIssue({
              id: `${clip.id}-missing-motion-audio`,
              severity: "warning",
              code: "MISSING_ASSET",
              message: `Motion "${motionDef.name}" declares audio but lists no packaged sound assets.`,
              trackId: track.id,
              clipId: clip.id
            });
          }
        }
      } else {
        const asset = assetMap.get(clip.assetId);
        if (!asset) {
          pushIssue({
            id: `${clip.id}-missing-asset`,
            severity: "error",
            code: "MISSING_ASSET",
            message: `Referenced asset "${clip.assetId}" on ${track.name} is missing from Media Library.`,
            trackId: track.id,
            clipId: clip.id
          });
        } else {
          const expectedAssetType = clip.kind === "image" ? "image" : clip.kind === "video" ? "video" : "audio";
          if (asset.type !== expectedAssetType) {
            pushIssue({
              id: `${clip.id}-wrong-type`,
              severity: "error",
              code: "WRONG_ASSET_TYPE",
              message: `Asset "${asset.name}" is ${asset.type}, expected ${expectedAssetType}.`,
              trackId: track.id,
              clipId: clip.id
            });
          } else if (asset.missing) {
            pushIssue({
              id: `${clip.id}-missing-file`,
              severity: "warning",
              code: "MISSING_ASSET",
              message: `Asset file "${asset.name}" is missing on disk (${asset.relativePath}).`,
              trackId: track.id,
              clipId: clip.id
            });
          }
        }
      }
      if (clip.kind === "audio" || clip.kind === "video") {
        if (!Number.isFinite(clip.offsetFrames) || clip.offsetFrames < 0 || !Number.isFinite(clip.fadeInFrames) || clip.fadeInFrames < 0 || !Number.isFinite(clip.fadeOutFrames) || clip.fadeOutFrames < 0) {
          pushIssue({
            id: `${clip.id}-negative-audio-frames`,
            severity: "error",
            code: "NEGATIVE_FRAME",
            message: `Clip on ${track.name} has negative trim/offset or fade frame counts.`,
            trackId: track.id,
            clipId: clip.id
          });
        }
        const duration = clip.endFrame - clip.startFrame;
        if (duration > 0 && clip.fadeInFrames + clip.fadeOutFrames > duration) {
          pushIssue({
            id: `${clip.id}-fade-overflow`,
            severity: "warning",
            code: "FADE_OVERFLOW",
            message: `Fade In (${clip.fadeInFrames}f) + Fade Out (${clip.fadeOutFrames}f) exceeds clip duration (${duration}f) on ${track.name}.`,
            trackId: track.id,
            clipId: clip.id
          });
        }
        const asset = assetMap.get(clip.assetId);
        if (asset && !asset.missing && typeof asset.durationSeconds === "number" && asset.durationSeconds > 0 && Number.isFinite(settings.fps) && settings.fps > 0) {
          const sourceFrames = Math.round(asset.durationSeconds * settings.fps);
          if (clip.offsetFrames >= sourceFrames) {
            pushIssue({
              id: `${clip.id}-offset-exceeds-source`,
              severity: "warning",
              code: "SOURCE_TRIM_OUT_OF_RANGE",
              message: `Source trim offset (${clip.offsetFrames}f) meets or exceeds "${asset.name}" length (${sourceFrames}f).`,
              trackId: track.id,
              clipId: clip.id
            });
          } else if (duration > 0 && clip.offsetFrames + duration > sourceFrames + 1) {
            pushIssue({
              id: `${clip.id}-duration-exceeds-source`,
              severity: "warning",
              code: "SOURCE_TRIM_OUT_OF_RANGE",
              message: `Offset + duration (${clip.offsetFrames + duration}f) exceeds "${asset.name}" length (${sourceFrames}f); audio ends early.`,
              trackId: track.id,
              clipId: clip.id
            });
          }
        }
      }
      if (clip.startFrame >= 0 && clip.endFrame > clip.startFrame) {
        validClipsForOverlap.push(clip);
      }
    }
    if (track.type === "image" || track.type === "video" || track.type === "narration") {
      const sorted = [...validClipsForOverlap].sort((a, b) => a.startFrame - b.startFrame);
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          const a = sorted[i];
          const b = sorted[j];
          if (b.startFrame >= a.endFrame) break;
          const overlapStart = Math.max(a.startFrame, b.startFrame);
          const overlapEnd = Math.min(a.endFrame, b.endFrame);
          if (overlapEnd > overlapStart) {
            pushIssue({
              id: `${a.id}-${b.id}-overlap`,
              severity: "warning",
              code: "TRACK_OVERLAP",
              message: `${track.name} clips overlap across frames [${overlapStart}, ${overlapEnd}).`,
              trackId: track.id,
              clipId: b.id
            });
          }
        }
      }
    }
  }
  const allIssues = [...errors, ...warnings];
  return {
    valid: errors.length === 0,
    compositionDurationInFrames,
    errors,
    warnings,
    allIssues,
    clipIssuesById
  };
}

// server/render/remotionRenderer.ts
var __filename3 = fileURLToPath3(import.meta.url);
var __dirname3 = path6.dirname(__filename3);
var WORKSPACE_ROOT_DIR = path6.resolve(__dirname3, "..", "..");
var DEFAULT_RENDER_OUTPUT_DIR = path6.resolve(WORKSPACE_ROOT_DIR, "out");
var REMOTION_ENTRY_POINT = path6.resolve(WORKSPACE_ROOT_DIR, "src", "remotion", "index.ts");
var STUDIO_COMPOSITION_ID = "StudioComposition";
var activeServerPort = null;
function setActiveServerPort(port2) {
  activeServerPort = port2;
}
var renderJobs = /* @__PURE__ */ new Map();
var cachedServeUrlPromise = null;
async function getBundleLocation() {
  if (!cachedServeUrlPromise) {
    cachedServeUrlPromise = bundle({
      entryPoint: REMOTION_ENTRY_POINT,
      onProgress: () => void 0
    }).catch((err) => {
      cachedServeUrlPromise = null;
      throw err;
    });
  }
  return cachedServeUrlPromise;
}
function listBuiltInMotionDefinitionsForServer() {
  const defs = [];
  for (const entry of BUILT_IN_MOTION_CONFIGS) {
    const parsed = motionConfigJsonSchema.safeParse(entry.config);
    if (!parsed.success) continue;
    const cfg = parsed.data;
    defs.push({
      id: cfg.id,
      name: cfg.name,
      description: cfg.description,
      category: cfg.category,
      defaultDurationInFrames: cfg.defaultDurationInFrames,
      componentPath: `src/motions/built-in/${entry.folder}/${cfg.componentPath.replace(/^\.\//, "")}`,
      configSchema: cfg.configSchema,
      assets: cfg.assets,
      isBuiltIn: true,
      hasAudio: cfg.hasAudio ?? false
    });
  }
  return defs;
}
function resolveSafeOutputTarget(options) {
  const rawDir = options.outputDir?.trim() ? options.outputDir.trim() : DEFAULT_RENDER_OUTPUT_DIR;
  if (rawDir.includes("\0")) {
    throw new Error("Output folder path contains invalid null byte.");
  }
  const resolvedDir = path6.isAbsolute(rawDir) ? path6.resolve(rawDir) : path6.resolve(WORKSPACE_ROOT_DIR, rawDir);
  if (fs7.existsSync(resolvedDir) && !fs7.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Output path "${resolvedDir}" exists and is not a folder.`);
  }
  fs7.mkdirSync(resolvedDir, { recursive: true });
  fs7.accessSync(resolvedDir, fs7.constants.W_OK);
  const ext = `.${options.outputFormat}`;
  const rawBaseName = path6.basename(options.outputFilename?.trim() || `${options.projectId}-render`);
  const stem = path6.basename(rawBaseName, path6.extname(rawBaseName)).replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  const outputFilename = `${stem || "render"}${ext}`;
  const outputPath = path6.resolve(resolvedDir, outputFilename);
  if (!outputPath.startsWith(resolvedDir + path6.sep)) {
    throw new Error("Resolved output file escapes the selected output folder.");
  }
  return {
    outputDir: resolvedDir,
    outputFilename,
    outputPath
  };
}
function listSuggestedOutputFolders(projectId) {
  const folders = [
    { label: "Workspace Output (out/)", path: DEFAULT_RENDER_OUTPUT_DIR },
    {
      label: `Project Renders (projects/${projectId}/renders)`,
      path: path6.resolve(WORKSPACE_ROOT_DIR, "projects", projectId, "renders")
    }
  ];
  const homeVideos = path6.resolve(os4.homedir(), "Videos");
  if (fs7.existsSync(homeVideos)) {
    folders.push({ label: "User Videos (~/Videos)", path: homeVideos });
  }
  return folders;
}
async function validateBeforeRender(input) {
  const settingsCheck = projectSettingsSchema.safeParse(input.settings);
  if (!settingsCheck.success) {
    const msg = settingsCheck.error.issues[0]?.message ?? "Invalid project settings.";
    return {
      valid: false,
      compositionDurationInFrames: 0,
      totalFramesToRender: 0,
      inclusiveFrameRange: null,
      resolvedAssets: [],
      resolvedMotions: [],
      issues: [
        {
          id: "render-invalid-settings",
          severity: "error",
          code: "INVALID_COMPOSITION_DURATION",
          message: msg
        }
      ],
      warnings: [],
      errors: [msg]
    };
  }
  const settings = settingsCheck.data;
  const projectPaths = resolveProjectMediaPaths(input.projectId);
  const diskAssets = await readAssetsManifest(projectPaths).catch(() => []);
  const diskAssetById = new Map(diskAssets.map((a) => [a.id, a]));
  const inputAssets = input.assets ?? diskAssets;
  const mergedAssets = inputAssets.map((asset) => {
    const diskEntry = diskAssetById.get(asset.id);
    const resolvedFile = resolveContainedAssetPath(projectPaths, asset.relativePath);
    const existsOnDisk = resolvedFile ? fs7.existsSync(resolvedFile) : false;
    return {
      ...diskEntry ?? asset,
      ...asset,
      missing: !existsOnDisk
    };
  });
  for (const extra of diskAssets) {
    if (!mergedAssets.some((a) => a.id === extra.id)) {
      mergedAssets.push(extra);
    }
  }
  const builtInMotions = listBuiltInMotionDefinitionsForServer();
  const customScan = await scanCustomMotions();
  const resolvedMotions = [...builtInMotions, ...customScan.motions];
  const report = validateTimeline(settings, input.tracks, mergedAssets, resolvedMotions);
  const errors = report.errors.map((e) => e.message);
  const warnings = [];
  for (const issue of report.warnings) {
    if (issue.code === "MISSING_ASSET" || issue.code === "SOURCE_TRIM_OUT_OF_RANGE" || issue.code === "MISSING_MOTION") {
      errors.push(issue.message);
    } else {
      warnings.push(issue.message);
    }
  }
  const bgImage = settings.backgroundImage.trim();
  if (bgImage.startsWith(`/projects/${encodeURIComponent(projectPaths.projectId)}/`)) {
    const relBg = decodeURIComponent(
      bgImage.slice(`/projects/${encodeURIComponent(projectPaths.projectId)}/`.length)
    );
    const resolvedBg = resolveContainedAssetPath(projectPaths, relBg);
    if (!resolvedBg || !fs7.existsSync(resolvedBg)) {
      errors.push(`Background image file is missing on disk: ${bgImage}`);
    }
  }
  const invalidCustomMap = new Map(
    customScan.invalidFolders.map((item) => [item.folder, item.reason])
  );
  for (const track of input.tracks) {
    for (const clip of track.clips) {
      if (clip.kind === "motion" && invalidCustomMap.has(clip.motionId)) {
        errors.push(
          `Custom motion "${clip.motionId}" failed validation: ${invalidCustomMap.get(clip.motionId)}`
        );
      }
    }
  }
  let inclusiveFrameRange = null;
  let totalFramesToRender = report.compositionDurationInFrames;
  if (input.frameRange) {
    const { startFrame, endFrame } = input.frameRange;
    if (!Number.isInteger(startFrame) || !Number.isInteger(endFrame) || startFrame < 0 || endFrame <= startFrame || endFrame > report.compositionDurationInFrames) {
      errors.push(
        `Invalid selected render range [${startFrame}, ${endFrame}). Must satisfy 0 <= startFrame < endFrame <= ${report.compositionDurationInFrames}.`
      );
    } else {
      inclusiveFrameRange = [startFrame, endFrame - 1];
      totalFramesToRender = endFrame - startFrame;
    }
  }
  return {
    valid: errors.length === 0,
    compositionDurationInFrames: report.compositionDurationInFrames,
    totalFramesToRender,
    inclusiveFrameRange,
    resolvedAssets: mergedAssets,
    resolvedMotions,
    issues: report.allIssues,
    warnings,
    errors
  };
}
function getCodecOptions(format, quality) {
  const crfMap = {
    draft: 28,
    standard: 22,
    high: 18,
    lossless: 12
  };
  if (format === "webm") {
    return {
      codec: "vp8",
      crf: crfMap[quality],
      audioCodec: "opus"
    };
  }
  return {
    codec: "h264",
    crf: crfMap[quality],
    audioCodec: "aac",
    pixelFormat: "yuv420p"
  };
}
async function withLocalAssetServer(fn) {
  if (activeServerPort) {
    return fn(`http://127.0.0.1:${activeServerPort}`);
  }
  const app2 = express();
  app2.use(cors());
  app2.use("/projects", express.static(path6.resolve(WORKSPACE_ROOT_DIR, "projects")));
  app2.use("/public/assets", express.static(path6.resolve(WORKSPACE_ROOT_DIR, "public", "assets")));
  app2.use("/assets", express.static(path6.resolve(WORKSPACE_ROOT_DIR, "public", "assets")));
  app2.use("/motions", express.static(MOTIONS_ROOT_DIR));
  app2.get("/api/motions/:id/bundle.mjs", async (req, res) => {
    try {
      const code = await compileCustomMotionBundle(req.params.id);
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.send(code);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Motion not found." });
    }
  });
  const server = http.createServer(app2);
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  const port2 = typeof addr === "object" && addr ? addr.port : 3001;
  try {
    return await fn(`http://127.0.0.1:${port2}`);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
}
function emitJobUpdate(job) {
  job.publicState.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  job.emitter.emit("update", { ...job.publicState });
}
async function startRenderJob(input) {
  const outputFormat = input.outputFormat ?? input.settings.outputFormat ?? "mp4";
  const quality = input.quality ?? input.settings.quality ?? "high";
  const validation = await validateBeforeRender(input);
  if (!validation.valid) {
    const err = new Error(validation.errors[0] ?? "Pre-render validation failed.");
    err.issues = validation.issues;
    err.errors = validation.errors;
    throw err;
  }
  const target = resolveSafeOutputTarget({
    projectId: input.projectId,
    outputDir: input.outputDir,
    outputFilename: input.outputFilename,
    outputFormat
  });
  const jobId = crypto3.randomUUID();
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const { cancelSignal, cancel } = makeCancelSignal();
  const job = {
    publicState: {
      jobId,
      projectId: input.projectId,
      status: "queued",
      stage: "Queued",
      progress: 0,
      renderedFrames: 0,
      encodedFrames: 0,
      totalFrames: validation.totalFramesToRender,
      outputPath: target.outputPath,
      outputFilename: target.outputFilename,
      outputFormat,
      quality,
      fileSizeBytes: null,
      warnings: validation.warnings,
      issues: validation.issues,
      error: null,
      createdAt: now,
      updatedAt: now,
      finishedAt: null
    },
    cancelRequested: false,
    cancelFn: cancel,
    emitter: new EventEmitter()
  };
  renderJobs.set(jobId, job);
  void (async () => {
    try {
      job.publicState.status = "bundling";
      job.publicState.stage = "Bundling studio composition";
      emitJobUpdate(job);
      await ensureBrowser();
      const serveUrl = await getBundleLocation();
      if (job.cancelRequested) return;
      await withLocalAssetServer(async (assetBaseUrl) => {
        const inputProps = {
          settings: input.settings,
          tracks: input.tracks,
          motions: validation.resolvedMotions,
          userPresets: input.userPresets ?? [],
          assets: validation.resolvedAssets,
          projectId: input.projectId,
          assetBaseUrl
        };
        const composition = await selectComposition({
          serveUrl,
          id: STUDIO_COMPOSITION_ID,
          inputProps
        });
        job.publicState.status = "rendering";
        job.publicState.stage = "Rendering frames & encoding MP4";
        emitJobUpdate(job);
        const codecOpts = getCodecOptions(outputFormat, quality);
        let lastEmitAt = 0;
        let lastStitchStage = null;
        await renderMedia({
          composition,
          serveUrl,
          codec: codecOpts.codec,
          crf: codecOpts.crf,
          audioCodec: codecOpts.audioCodec,
          pixelFormat: codecOpts.pixelFormat,
          outputLocation: target.outputPath,
          inputProps,
          frameRange: validation.inclusiveFrameRange ?? void 0,
          cancelSignal,
          onProgress: ({ progress, renderedFrames, encodedFrames, stitchStage }) => {
            if (job.cancelRequested) return;
            job.publicState.progress = Math.max(0, Math.min(1, progress));
            job.publicState.renderedFrames = renderedFrames;
            job.publicState.encodedFrames = encodedFrames;
            job.publicState.stage = stitchStage === "muxing" ? "Muxing audio and video" : `Rendering frame ${Math.min(validation.totalFramesToRender, renderedFrames)}/${validation.totalFramesToRender}`;
            const nowMs = Date.now();
            const stageChanged = stitchStage !== lastStitchStage;
            if (stageChanged || stitchStage === "muxing" || job.publicState.progress >= 1 || nowMs - lastEmitAt >= 150) {
              lastEmitAt = nowMs;
              lastStitchStage = stitchStage ?? null;
              emitJobUpdate(job);
            }
          }
        });
      });
      if (job.cancelRequested) {
        await fsp6.unlink(target.outputPath).catch(() => void 0);
        return;
      }
      const stats = await fsp6.stat(target.outputPath);
      job.publicState.status = "completed";
      job.publicState.stage = "Completed";
      job.publicState.progress = 1;
      job.publicState.fileSizeBytes = stats.size;
      job.publicState.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
      emitJobUpdate(job);
    } catch (err) {
      if (job.cancelRequested) {
        await fsp6.unlink(target.outputPath).catch(() => void 0);
        return;
      }
      const message = err instanceof Error ? err.message : "Render failed.";
      const isCancelled = message.toLowerCase().includes("cancel");
      job.publicState.status = isCancelled ? "cancelled" : "failed";
      job.publicState.stage = isCancelled ? "Cancelled" : "Failed";
      job.publicState.error = isCancelled ? "Render cancelled by user." : message;
      job.publicState.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
      await fsp6.unlink(target.outputPath).catch(() => void 0);
      emitJobUpdate(job);
    } finally {
      job.cancelFn = null;
    }
  })();
  return { ...job.publicState };
}
function getRenderJobStatus(jobId) {
  const job = renderJobs.get(jobId);
  return job ? { ...job.publicState } : null;
}
function listRenderJobs() {
  return Array.from(renderJobs.values()).map((j) => ({ ...j.publicState })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function cancelRenderJob(jobId) {
  const job = renderJobs.get(jobId);
  if (!job) return null;
  if (job.publicState.status === "completed" || job.publicState.status === "failed" || job.publicState.status === "cancelled") {
    return { ...job.publicState };
  }
  job.cancelRequested = true;
  job.publicState.status = "cancelled";
  job.publicState.stage = "Cancelling...";
  job.publicState.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
  job.cancelFn?.();
  emitJobUpdate(job);
  return { ...job.publicState };
}
function subscribeRenderJob(jobId, listener) {
  const job = renderJobs.get(jobId);
  if (!job) return null;
  job.emitter.on("update", listener);
  return () => {
    job.emitter.off("update", listener);
  };
}

// server/routes/render.ts
var renderRouter = Router4();
renderRouter.get("/folders", (req, res) => {
  try {
    const projectId = sanitizeProjectId(req.query.projectId);
    res.json({ folders: listSuggestedOutputFolders(projectId) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid projectId." });
  }
});
renderRouter.get("/jobs", (_req, res) => {
  res.json({ jobs: listRenderJobs() });
});
renderRouter.post("/validate", async (req, res) => {
  try {
    const body = req.body ?? {};
    const result = await validateBeforeRender(body);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      valid: false,
      errors: [err instanceof Error ? err.message : "Validation failed."],
      warnings: [],
      issues: []
    });
  }
});
renderRouter.post("/start", async (req, res) => {
  try {
    const body = req.body ?? {};
    const job = await startRenderJob(body);
    res.status(202).json({ job });
  } catch (err) {
    const typed = err;
    res.status(400).json({
      error: typed.message || "Unable to start render.",
      errors: typed.errors ?? [typed.message || "Unable to start render."],
      issues: typed.issues ?? []
    });
  }
});
renderRouter.get("/:jobId/status", (req, res) => {
  const status = getRenderJobStatus(req.params.jobId);
  if (!status) {
    res.status(404).json({ error: "Render job not found." });
    return;
  }
  res.json({ job: status });
});
renderRouter.get("/:jobId/events", (req, res) => {
  const initial = getRenderJobStatus(req.params.jobId);
  if (!initial) {
    res.status(404).json({ error: "Render job not found." });
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  const sendState = (state) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(state)}

`);
  };
  sendState(initial);
  if (initial.status === "completed" || initial.status === "failed" || initial.status === "cancelled") {
    res.end();
    return;
  }
  const unsubscribe = subscribeRenderJob(req.params.jobId, (nextState) => {
    sendState(nextState);
    if (nextState.status === "completed" || nextState.status === "failed" || nextState.status === "cancelled") {
      unsubscribe?.();
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  });
  req.on("close", () => {
    unsubscribe?.();
  });
});
renderRouter.post("/:jobId/cancel", (req, res) => {
  const job = cancelRenderJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Render job not found." });
    return;
  }
  res.json({ job });
});
renderRouter.get("/:jobId/download", (req, res) => {
  const job = getRenderJobStatus(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Render job not found." });
    return;
  }
  if (job.status !== "completed" || !job.outputPath || !fs8.existsSync(job.outputPath)) {
    res.status(400).json({ error: "Rendered output file is not ready." });
    return;
  }
  const filename = path7.basename(job.outputPath);
  res.download(job.outputPath, filename);
});

// server/routes/waveform.ts
import { spawn } from "node:child_process";
import fs9 from "node:fs";
import fsp7 from "node:fs/promises";
import { Router as Router5 } from "express";
var waveformCache = /* @__PURE__ */ new Map();
var MAX_PCM_BYTES = 24 * 1024 * 1024;
function extractFfmpegPeaks(filePath, sampleCount) {
  return new Promise((resolve) => {
    const args = [
      "-v",
      "error",
      "-i",
      filePath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "f32le",
      "pipe:1"
    ];
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let totalBytes = 0;
    let stderrText = "";
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      finish({ available: false, peaks: [], reason: "Waveform extraction timed out." });
    }, 15e3);
    proc.stdout.on("data", (chunk) => {
      if (totalBytes >= MAX_PCM_BYTES) return;
      const remaining = MAX_PCM_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      chunks.push(slice);
      totalBytes += slice.length;
    });
    proc.stderr.on("data", (chunk) => {
      if (stderrText.length < 2e3) {
        stderrText += chunk.toString("utf-8");
      }
    });
    proc.on("error", (err) => {
      const code = err.code;
      finish({
        available: false,
        peaks: [],
        reason: code === "ENOENT" ? "ffmpeg is not installed on this server." : err.message || "Failed to invoke ffmpeg."
      });
    });
    proc.on("close", (code) => {
      const pcmBuffer = Buffer.concat(chunks);
      const floatCount = Math.floor(pcmBuffer.length / 4);
      if (code !== 0 || floatCount === 0) {
        finish({
          available: false,
          peaks: [],
          reason: stderrText.trim() || "No decodable audio stream found for waveform extraction."
        });
        return;
      }
      const rawBuckets = new Array(sampleCount).fill(0);
      let globalMax = 0;
      for (let i = 0; i < floatCount; i += 1) {
        const sample = Math.abs(pcmBuffer.readFloatLE(i * 4));
        if (!Number.isFinite(sample)) continue;
        const bucket = Math.min(
          sampleCount - 1,
          Math.floor(i / floatCount * sampleCount)
        );
        if (sample > rawBuckets[bucket]) {
          rawBuckets[bucket] = sample;
        }
        if (sample > globalMax) {
          globalMax = sample;
        }
      }
      const divisor = globalMax > 1e-4 ? globalMax : 1;
      const peaks = rawBuckets.map(
        (val) => Number(Math.min(1, Math.max(0, val / divisor)).toFixed(4))
      );
      finish({ available: true, peaks });
    });
  });
}
var waveformRouter = Router5();
waveformRouter.get("/", async (req, res) => {
  try {
    const projectId = typeof req.query.projectId === "string" ? req.query.projectId : void 0;
    const assetId = typeof req.query.assetId === "string" ? req.query.assetId.trim() : "";
    const requestedSamples = Number(req.query.samples ?? 120);
    const samples = Number.isFinite(requestedSamples) ? Math.max(24, Math.min(360, Math.round(requestedSamples))) : 120;
    if (!assetId) {
      res.status(400).json({ error: "assetId query parameter is required." });
      return;
    }
    const paths = resolveProjectMediaPaths(projectId);
    const assets = await readAssetsManifest(paths);
    const asset = assets.find((item) => item.id === assetId);
    if (!asset) {
      res.status(404).json({ error: `Asset "${assetId}" not found.` });
      return;
    }
    if (asset.type !== "audio" && asset.type !== "video") {
      res.status(400).json({ error: `Asset "${asset.name}" is not an audio or video file.` });
      return;
    }
    const resolvedFile = resolveContainedAssetPath(paths, asset.relativePath);
    if (!resolvedFile || !fs9.existsSync(resolvedFile)) {
      res.status(404).json({
        available: false,
        assetId: asset.id,
        samples,
        peaks: [],
        reason: `Audio file missing on disk: ${asset.relativePath}`
      });
      return;
    }
    const stat = await fsp7.stat(resolvedFile);
    const cacheKey = `${paths.projectId}:${asset.id}:${samples}:${stat.mtimeMs}`;
    const cached = waveformCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const extracted = await extractFfmpegPeaks(resolvedFile, samples);
    const payload = {
      available: extracted.available,
      assetId: asset.id,
      samples,
      peaks: extracted.peaks,
      ...extracted.reason ? { reason: extracted.reason } : {}
    };
    if (extracted.available) {
      waveformCache.set(cacheKey, payload);
    }
    res.json(payload);
  } catch (err) {
    res.status(400).json({
      available: false,
      peaks: [],
      error: err instanceof Error ? err.message : "Failed to extract waveform."
    });
  }
});

// server/index.ts
dotenv.config();
var __filename4 = fileURLToPath4(import.meta.url);
var __dirname4 = path8.dirname(__filename4);
var rootDir = path8.resolve(__dirname4, "..");
function resolvePort() {
  const portArg = process.argv.find((arg) => arg.startsWith("--port="));
  if (portArg) {
    const parsed = Number(portArg.slice("--port=".length));
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  const envPort = Number(process.env.API_PORT || process.env.PORT || 3001);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 3001;
}
var app = express2();
var port = resolvePort();
var projectsDir = path8.resolve(rootDir, "projects");
var publicAssetsDir = path8.resolve(rootDir, "public", "assets");
var distDir = path8.resolve(rootDir, "dist");
var distIndexPath = path8.resolve(distDir, "index.html");
fs10.mkdirSync(projectsDir, { recursive: true });
fs10.mkdirSync(publicAssetsDir, { recursive: true });
fs10.mkdirSync(CUSTOM_MOTIONS_DIR, { recursive: true });
app.use(cors2());
app.use(express2.json({ limit: "25mb" }));
app.use("/projects", express2.static(projectsDir));
app.use("/public/assets", express2.static(publicAssetsDir));
app.use("/assets", express2.static(publicAssetsDir));
app.use("/motions", express2.static(MOTIONS_ROOT_DIR));
function handleHealth(_req, res) {
  res.json({
    status: "ok",
    service: "autovideogenerator-studio",
    timestamp: (/* @__PURE__ */ new Date()).toISOString()
  });
}
app.get("/api/health", handleHealth);
app.get("/health", handleHealth);
app.use("/api/media", mediaRouter);
app.use("/api/motions", motionsRouter);
app.use("/api/projects", projectsRouter);
app.use("/api/render", renderRouter);
app.use("/api/waveform", waveformRouter);
var isDevPortFlag = process.argv.some((arg) => arg.startsWith("--port="));
if (!isDevPortFlag && fs10.existsSync(distIndexPath)) {
  app.use(express2.static(distDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/projects/") || req.path.startsWith("/public/assets/") || req.path.startsWith("/assets/")) {
      next();
      return;
    }
    res.sendFile(distIndexPath);
  });
}
app.all("/api/*", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
});
app.use((err, req, res, _next) => {
  const typed = err;
  const status = typeof typed?.status === "number" ? typed.status : typeof typed?.statusCode === "number" ? typed.statusCode : 500;
  let message = typed?.message || "Unexpected server error.";
  if (typed?.type === "entity.too.large") {
    message = "Request payload is too large.";
  } else if (err instanceof SyntaxError && status === 400) {
    message = "Invalid JSON request body.";
  }
  if (res.headersSent) {
    res.end();
    return;
  }
  if (req.path.startsWith("/api")) {
    res.status(status).json({ error: message });
    return;
  }
  res.status(status).type("text/plain").send(message);
});
app.listen(port, "0.0.0.0", () => {
  setActiveServerPort(port);
  console.log(`AutoVideoGenerator Studio server listening on http://localhost:${port}`);
});
