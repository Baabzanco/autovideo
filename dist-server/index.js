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
var PRESET_CATEGORIES = [
  "Before & After",
  "Animated Callouts",
  "Quote Animation",
  "Kinetic Typography",
  "Custom Transitions",
  "Chapter Titles",
  "YouTube Motion Graphics"
];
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
var DEFAULT_FONT_FAMILY_OPTIONS = [
  { label: "Inter / System Sans", value: "Inter, system-ui, -apple-system, sans-serif" },
  { label: "Plus Jakarta Sans", value: '"Plus Jakarta Sans", Inter, system-ui, sans-serif' },
  { label: "Space Grotesk", value: '"Space Grotesk", Inter, system-ui, sans-serif' },
  { label: "Georgia Serif", value: 'Georgia, "Times New Roman", serif' },
  { label: "Playfair Editorial", value: '"Playfair Display", Georgia, serif' },
  { label: "Vazirmatn (Persian / Arabic)", value: '"Vazirmatn", "Noto Naskh Arabic", Tahoma, sans-serif' },
  { label: "Noto Naskh Arabic", value: '"Noto Naskh Arabic", "Vazirmatn", serif' },
  { label: "JetBrains Mono", value: '"JetBrains Mono", ui-monospace, monospace' },
  { label: "Impact Display", value: 'Impact, "Arial Black", sans-serif' }
];
var DEFAULT_FONT_WEIGHT_OPTIONS = [
  { label: "Regular (400)", value: "400" },
  { label: "Medium (500)", value: "500" },
  { label: "SemiBold (600)", value: "600" },
  { label: "Bold (700)", value: "700" },
  { label: "ExtraBold (800)", value: "800" },
  { label: "Black (900)", value: "900" }
];
var DEFAULT_BLEND_MODE_OPTIONS = [
  { label: "Normal", value: "normal" },
  { label: "Screen", value: "screen" },
  { label: "Overlay", value: "overlay" },
  { label: "Multiply", value: "multiply" },
  { label: "Soft Light", value: "soft-light" },
  { label: "Lighten", value: "lighten" },
  { label: "Darken", value: "darken" }
];
var DEFAULT_EASING_OPTIONS = [
  { label: "Linear", value: "linear" },
  { label: "Ease In", value: "easeIn" },
  { label: "Ease Out", value: "easeOut" },
  { label: "Ease In Out", value: "easeInOut" },
  { label: "Smooth", value: "smooth" },
  { label: "Ease Out Cubic", value: "easeOutCubic" },
  { label: "Ease In Out Cubic", value: "easeInOutCubic" },
  { label: "Spring", value: "spring" },
  { label: "Bounce", value: "bounce" },
  { label: "Overshoot", value: "overshoot" },
  { label: "Custom Cubic B\xE9zier", value: "cubicBezier" }
];
var DEFAULT_DIRECTION_OPTIONS = [
  { label: "Slide Up", value: "up" },
  { label: "Slide Down", value: "down" },
  { label: "Slide Left", value: "left" },
  { label: "Slide Right", value: "right" },
  { label: "Center Fade", value: "center" },
  { label: "Scale Pop", value: "scale" }
];
var DEFAULT_LOOP_OPTIONS = [
  { label: "None (Play Once)", value: "none" },
  { label: "Loop", value: "loop" },
  { label: "Ping-Pong", value: "pingpong" }
];
var DEFAULT_ANCHOR_OPTIONS = [
  { label: "Center", value: "center" },
  { label: "Top Left", value: "top left" },
  { label: "Top Center", value: "top center" },
  { label: "Top Right", value: "top right" },
  { label: "Center Left", value: "center left" },
  { label: "Center Right", value: "center right" },
  { label: "Bottom Left", value: "bottom left" },
  { label: "Bottom Center", value: "bottom center" },
  { label: "Bottom Right", value: "bottom right" }
];
var DEFAULT_ALIGN_PRESET_OPTIONS = [
  { label: "Center", value: "center" },
  { label: "Top", value: "top" },
  { label: "Bottom", value: "bottom" },
  { label: "Left", value: "left" },
  { label: "Right", value: "right" },
  { label: "Bottom Left", value: "bottom-left" },
  { label: "Bottom Right", value: "bottom-right" },
  { label: "Top Left", value: "top-left" },
  { label: "Top Right", value: "top-right" }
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
  durationPolicy: "fit-content",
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

// src/presets/registry.ts
import { z as z6 } from "zod";

// src/presets/easing.ts
function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}
function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
function parseNumber(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
function parseString(value, fallback) {
  return typeof value === "string" ? value : fallback;
}
function parseBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}
function parseBezier(value, fallback = [0.22, 1, 0.36, 1]) {
  if (Array.isArray(value) && value.length === 4) {
    const nums = value.map((v, i) => parseNumber(v, fallback[i]));
    return [
      clamp(nums[0], 0, 1),
      clamp(nums[1], -1, 2),
      clamp(nums[2], 0, 1),
      clamp(nums[3], -1, 2)
    ];
  }
  return fallback;
}
function cubicBezier(t, points) {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const [x1, y1, x2, y2] = points;
  const sampleCurveX = (u2) => ((1 - 3 * x2 + 3 * x1) * u2 + (3 * x2 - 6 * x1)) * u2 * u2 + 3 * x1 * u2;
  const sampleCurveY = (u2) => ((1 - 3 * y2 + 3 * y1) * u2 + (3 * y2 - 6 * y1)) * u2 * u2 + 3 * y1 * u2;
  const sampleCurveDerivativeX = (u2) => (3 * (1 - 3 * x2 + 3 * x1) * u2 + 2 * (3 * x2 - 6 * x1)) * u2 + 3 * x1;
  let u = x;
  for (let i = 0; i < 8; i += 1) {
    const err = sampleCurveX(u) - x;
    if (Math.abs(err) < 1e-6) {
      return sampleCurveY(u);
    }
    const deriv = sampleCurveDerivativeX(u);
    if (Math.abs(deriv) < 1e-6) break;
    u -= err / deriv;
  }
  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < 16; i += 1) {
    const val = sampleCurveX(u);
    if (Math.abs(val - x) < 1e-6) break;
    if (x > val) lo = u;
    else hi = u;
    u = (lo + hi) * 0.5;
  }
  return sampleCurveY(u);
}
function easeBounceOut(t) {
  const x = clamp01(t);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) {
    return n1 * x * x;
  }
  if (x < 2 / d1) {
    const p2 = x - 1.5 / d1;
    return n1 * p2 * p2 + 0.75;
  }
  if (x < 2.5 / d1) {
    const p2 = x - 2.25 / d1;
    return n1 * p2 * p2 + 0.9375;
  }
  const p = x - 2.625 / d1;
  return n1 * p * p + 0.984375;
}
function easeOvershoot(t, amount = 1.70158) {
  const x = clamp01(t);
  const c1 = Math.max(0.1, amount);
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
function easeSpring(t, overshoot = 0.35) {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const damping = clamp(7.5 - overshoot * 4.5, 2.2, 10);
  const freq = clamp(9 + overshoot * 8, 6, 18);
  return 1 - Math.exp(-damping * x) * Math.cos(freq * x);
}
function applyPresetEasing(t, easing, options) {
  const x = clamp01(t);
  const overshootAmt = clamp(options?.overshoot ?? 0.25, 0, 1);
  switch (easing) {
    case "linear":
      return x;
    case "easeIn":
      return x * x;
    case "easeOut":
      return 1 - (1 - x) * (1 - x);
    case "easeInOut":
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case "smooth":
      return cubicBezier(x, [0.22, 1, 0.36, 1]);
    case "easeOutCubic":
      return 1 - Math.pow(1 - x, 3);
    case "easeInOutCubic":
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case "bounce":
      return easeBounceOut(x);
    case "overshoot":
      return easeOvershoot(x, 0.9 + overshootAmt * 2.4);
    case "spring":
      return easeSpring(x, overshootAmt);
    case "cubicBezier":
      return cubicBezier(x, options?.bezier ?? [0.22, 1, 0.36, 1]);
    default:
      return x;
  }
}
function getDirectionVector(direction) {
  switch (direction) {
    case "left":
      return { x: 1, y: 0 };
    case "right":
      return { x: -1, y: 0 };
    case "up":
      return { x: 0, y: 1 };
    case "down":
      return { x: 0, y: -1 };
    case "center":
    case "scale":
    default:
      return { x: 0, y: 0 };
  }
}
function evaluateStandardPresetAnimation(context) {
  const fps = Math.max(1, context.fps || 30);
  const safeTotalFrames = Math.max(1, context.totalFrames || 1);
  const rawFrame = clamp(context.localFrame, 0, safeTotalFrames);
  const speed = clamp(parseNumber(context.params.animationSpeed, 1), 0.25, 4);
  const delaySec = Math.max(0, parseNumber(context.params.delay, 0));
  const enterSecRaw = Math.max(0.05, parseNumber(context.params.entranceDuration, 0.6) / speed);
  const holdSecRaw = Math.max(0, parseNumber(context.params.holdDuration, 1.4));
  const exitSecRaw = Math.max(0, parseNumber(context.params.exitDuration, 0.5) / speed);
  const staggerSec = Math.max(0, parseNumber(context.params.stagger, 0.08) / speed);
  const loopMode = parseString(context.params.loopMode, "none");
  const reverse = parseBoolean(context.params.reverse, false);
  const direction = parseString(context.params.direction, "up");
  const easing = parseString(context.params.easing, "easeOutCubic");
  const bezier = parseBezier(context.params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(context.params.overshoot, 0.25), 0, 1);
  const durationBehavior = parseString(context.params.durationBehavior, "preserve-phases");
  const lifecycleMode = parseString(
    context.params.lifecycleMode,
    "complete"
  );
  const enterSec = lifecycleMode === "hold-only" || lifecycleMode === "outro-only" ? 0 : enterSecRaw;
  const exitSec = lifecycleMode === "intro-only" || lifecycleMode === "hold-only" ? 0 : exitSecRaw;
  const totalSec = safeTotalFrames / fps;
  let elapsedSec = rawFrame / fps;
  if (reverse) {
    elapsedSec = Math.max(0, totalSec - elapsedSec);
  }
  const delayAdjusted = elapsedSec - delaySec;
  const activeSpan = Math.max(0.05, totalSec - delaySec);
  let effectiveSec = delayAdjusted;
  let timelineProgress = delayAdjusted <= 0 ? 0 : clamp01(delayAdjusted / activeSpan);
  if (delayAdjusted > 0) {
    const cycleSec = Math.max(0.25, enterSec + holdSecRaw + exitSec);
    if (loopMode === "loop") {
      effectiveSec = delayAdjusted % cycleSec;
      timelineProgress = clamp01(effectiveSec / cycleSec);
    } else if (loopMode === "pingpong") {
      const doubleCycle = cycleSec * 2;
      const mod = delayAdjusted % doubleCycle;
      effectiveSec = mod <= cycleSec ? mod : doubleCycle - mod;
      timelineProgress = clamp01(effectiveSec / cycleSec);
    }
  }
  const desiredPhaseSum = enterSec + exitSec;
  const referenceSum = Math.max(0.25, enterSec + holdSecRaw + exitSec);
  const availableDuration = loopMode === "none" ? activeSpan : referenceSum;
  const scaleFactor = durationBehavior === "stretch" && loopMode === "none" ? availableDuration / referenceSum : desiredPhaseSum > availableDuration && desiredPhaseSum > 0 ? availableDuration / desiredPhaseSum : 1;
  const effEnter = enterSec * scaleFactor;
  const effExit = exitSec * scaleFactor;
  const exitStart = Math.max(effEnter, availableDuration - effExit);
  let phase = "hold";
  let enterRaw = 0;
  let exitRaw = 0;
  if (delayAdjusted < 0) {
    phase = "delay";
    enterRaw = 0;
    exitRaw = 0;
  } else if (lifecycleMode === "hold-only") {
    phase = "hold";
    enterRaw = 1;
    exitRaw = 0;
  } else if (effEnter > 0 && effectiveSec < effEnter) {
    phase = "entrance";
    enterRaw = clamp01(effectiveSec / effEnter);
    exitRaw = 0;
  } else if (effExit > 0 && effectiveSec >= exitStart) {
    phase = effectiveSec >= availableDuration ? "complete" : "exit";
    enterRaw = 1;
    exitRaw = clamp01((effectiveSec - exitStart) / effExit);
  } else {
    phase = "hold";
    enterRaw = 1;
    exitRaw = 0;
  }
  const enterProgress = effEnter === 0 ? delayAdjusted < 0 ? 0 : 1 : applyPresetEasing(enterRaw, easing, { bezier, overshoot });
  const exitProgress = effExit > 0 ? applyPresetEasing(exitRaw, "easeInOutCubic", { bezier, overshoot: 0 }) : 0;
  const presence = enterProgress * (1 - exitProgress);
  const clampedPresence = clamp01(presence);
  const transitionProgress = applyPresetEasing(timelineProgress, easing, { bezier, overshoot });
  const dirVec = getDirectionVector(direction);
  const motionDelta = 1 - enterProgress + exitProgress * -0.6;
  const offsetX = dirVec.x * motionDelta;
  const offsetY = dirVec.y * motionDelta;
  const getStaggerProgress = (index, totalItems) => {
    if (delayAdjusted < 0) return 0;
    if (effEnter === 0) return 1 - exitProgress;
    const count = Math.max(1, totalItems);
    const maxStaggerWindow = Math.min(effEnter * 0.65, staggerSec * Math.max(0, count - 1));
    const perItemDelay = count > 1 ? maxStaggerWindow * index / (count - 1) : 0;
    const itemDuration = Math.max(0.12, effEnter - maxStaggerWindow * 0.45);
    const itemRaw = clamp01((effectiveSec - perItemDelay) / itemDuration);
    const itemEnter = applyPresetEasing(itemRaw, easing, { bezier, overshoot });
    return itemEnter * (1 - exitProgress);
  };
  return {
    timelineProgress,
    enterProgress,
    exitProgress,
    presence,
    clampedPresence,
    offsetX,
    offsetY,
    transitionProgress,
    phase,
    getStaggerProgress
  };
}

// src/presets/beforeAfterDefinitions.ts
function buildMediaTransformFields(prefix) {
  const name = prefix === "before" ? "Before" : "After";
  return [
    {
      key: `${prefix}Media`,
      label: `${name} Media (Image / Video)`,
      section: "content",
      type: "media",
      mediaAccept: "any",
      description: `Independent ${name} image or video source`
    },
    {
      key: `${prefix}FitMode`,
      label: `${name} \u2014 Fit Mode`,
      section: "transform",
      displaySection: "layout",
      type: "select",
      options: [
        { label: "Cover (Fill)", value: "cover" },
        { label: "Contain (Letterbox)", value: "contain" },
        { label: "Stretch (Fill)", value: "fill" }
      ]
    },
    {
      key: `${prefix}PosX`,
      label: `${name} \u2014 Position X`,
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: -50,
      max: 50,
      step: 0.5,
      unit: "%"
    },
    {
      key: `${prefix}PosY`,
      label: `${name} \u2014 Position Y`,
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: -50,
      max: 50,
      step: 0.5,
      unit: "%"
    },
    {
      key: `${prefix}Scale`,
      label: `${name} \u2014 Scale`,
      section: "transform",
      type: "slider",
      min: 0.5,
      max: 3,
      step: 0.02,
      unit: "\xD7"
    },
    {
      key: `${prefix}Rotation`,
      label: `${name} \u2014 Rotation`,
      section: "transform",
      type: "slider",
      min: -180,
      max: 180,
      step: 1,
      unit: "\xB0"
    },
    {
      key: `${prefix}CropTop`,
      label: `${name} \u2014 Crop Top`,
      section: "transform",
      displaySection: "advanced",
      type: "slider",
      min: 0,
      max: 45,
      step: 1,
      unit: "%"
    },
    {
      key: `${prefix}CropRight`,
      label: `${name} \u2014 Crop Right`,
      section: "transform",
      displaySection: "advanced",
      type: "slider",
      min: 0,
      max: 45,
      step: 1,
      unit: "%"
    },
    {
      key: `${prefix}CropBottom`,
      label: `${name} \u2014 Crop Bottom`,
      section: "transform",
      displaySection: "advanced",
      type: "slider",
      min: 0,
      max: 45,
      step: 1,
      unit: "%"
    },
    {
      key: `${prefix}CropLeft`,
      label: `${name} \u2014 Crop Left`,
      section: "transform",
      displaySection: "advanced",
      type: "slider",
      min: 0,
      max: 45,
      step: 1,
      unit: "%"
    },
    {
      key: `${prefix}VideoOffset`,
      label: `${name} \u2014 Video Offset`,
      section: "content",
      displaySection: "advanced",
      groupLabel: "Video Playback Options",
      type: "number",
      min: 0,
      max: 600,
      step: 0.1,
      unit: "s",
      description: `Start offset in seconds if ${name} source is a video`
    },
    {
      key: `${prefix}Muted`,
      label: `${name} \u2014 Mute Video`,
      section: "content",
      displaySection: "advanced",
      groupLabel: "Video Playback Options",
      type: "boolean"
    }
  ];
}
var BEFORE_AFTER_MEDIA_DEFAULTS = {
  beforeMedia: "",
  beforeFitMode: "cover",
  beforePosX: 0,
  beforePosY: 0,
  beforeScale: 1,
  beforeRotation: 0,
  beforeCropTop: 0,
  beforeCropRight: 0,
  beforeCropBottom: 0,
  beforeCropLeft: 0,
  beforeVideoOffset: 0,
  beforeMuted: true,
  afterMedia: "",
  afterFitMode: "cover",
  afterPosX: 0,
  afterPosY: 0,
  afterScale: 1,
  afterRotation: 0,
  afterCropTop: 0,
  afterCropRight: 0,
  afterCropBottom: 0,
  afterCropLeft: 0,
  afterVideoOffset: 0,
  afterMuted: true
};
function buildLabelFields(allowCenter = true) {
  return [
    { key: "showLabels", label: "Show Before / After Labels", section: "content", type: "boolean" },
    { key: "beforeLabel", label: "Before Label", section: "content", type: "text", showWhen: { key: "showLabels", equals: true } },
    { key: "afterLabel", label: "After Label", section: "content", type: "text", showWhen: { key: "showLabels", equals: true } },
    {
      key: "labelPosition",
      label: "Label Placement",
      section: "content",
      type: "select",
      showWhen: { key: "showLabels", equals: true },
      options: [
        { label: "Top Corners", value: "top-corners" },
        { label: "Bottom Corners", value: "bottom-corners" },
        ...allowCenter ? [
          { label: "Top Center", value: "top-center" },
          { label: "Bottom Center", value: "bottom-center" }
        ] : [],
        { label: "Hidden", value: "hidden" }
      ]
    },
    {
      key: "labelBg",
      label: "Label Background",
      section: "appearance",
      type: "color",
      showWhen: { key: "showLabels", equals: true }
    },
    {
      key: "labelBgOpacity",
      label: "Label Background Opacity",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.05,
      showWhen: { key: "showLabels", equals: true }
    },
    {
      key: "labelRadius",
      label: "Label Corner Radius",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 32,
      step: 1,
      unit: "px",
      showWhen: { key: "showLabels", equals: true }
    },
    {
      key: "labelTextColor",
      label: "Label Text Color",
      section: "typography",
      type: "color",
      showWhen: { key: "showLabels", equals: true }
    },
    { key: "transparentBg", label: "Transparent Background", section: "appearance", type: "boolean" }
  ];
}
var BEFORE_AFTER_LABEL_DEFAULTS = {
  showLabels: true,
  beforeLabel: "BEFORE",
  afterLabel: "AFTER",
  labelPosition: "top-corners",
  labelBg: "#0f0a1c",
  labelBgOpacity: 0.72,
  labelRadius: 6,
  labelTextColor: "#f8fafc",
  transparentBg: false
};
function createBeforeAfterPresets(shared) {
  const {
    buildTransformFields: buildTransformFields2,
    commonTransformDefaults,
    buildAppearanceFields: buildAppearanceFields2,
    commonAppearanceDefaults,
    buildTypographyFields: buildTypographyFields2,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  return [
    // ── Preset 01 — Split Reveal (4s / 120f) ──────────────────────────────────
    {
      id: "ba-split-reveal",
      name: "Split Reveal",
      category: "Before & After",
      description: "Shared viewport with smooth animated clipping mask, optional handle, and Before/After labels.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any", description: "Original image or video source" },
        { key: "afterMedia", label: "After Source", accept: "any", description: "Transformed image or video source" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "title", label: "Optional Title", section: "content", type: "text" },
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(true),
        {
          key: "orientation",
          label: "Orientation",
          section: "content",
          type: "select",
          options: [
            { label: "Vertical Divider", value: "vertical" },
            { label: "Horizontal Divider", value: "horizontal" }
          ]
        },
        { key: "showHandle", label: "Show Handle", section: "appearance", type: "boolean" },
        {
          key: "handleShape",
          label: "Handle Shape",
          section: "appearance",
          type: "select",
          showWhen: { key: "showHandle", equals: true },
          options: [
            { label: "Circle", value: "circle" },
            { label: "Square", value: "square" },
            { label: "Pill", value: "pill" }
          ]
        },
        {
          key: "handleSize",
          label: "Handle Size",
          section: "appearance",
          type: "slider",
          min: 20,
          max: 80,
          step: 2,
          unit: "px",
          showWhen: { key: "showHandle", equals: true }
        },
        { key: "handleColor", label: "Handle Color", section: "appearance", type: "color", showWhen: { key: "showHandle", equals: true } },
        { key: "handleIconColor", label: "Handle Icon Color", section: "appearance", type: "color", showWhen: { key: "showHandle", equals: true } },
        { key: "dividerThickness", label: "Divider Thickness", section: "appearance", type: "slider", min: 0, max: 14, step: 0.5, unit: "px" },
        { key: "dividerColor", label: "Divider Color", section: "appearance", type: "color" },
        { key: "dividerOpacity", label: "Divider Opacity", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "startPct", label: "Start Reveal", section: "animation", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "endPct", label: "End Reveal", section: "animation", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "dividerPosition", label: "Divider Offset", section: "animation", type: "slider", min: -30, max: 30, step: 1, unit: "%" },
        { key: "backAndForth", label: "Back-and-Forth Sweep", section: "animation", type: "boolean" },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        title: "",
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        orientation: "vertical",
        showHandle: true,
        handleShape: "circle",
        handleSize: 42,
        handleColor: "#ffffff",
        handleIconColor: "#1b1228",
        dividerThickness: 3,
        dividerColor: "#ffffff",
        dividerOpacity: 0.95,
        startPct: 12,
        endPct: 88,
        dividerPosition: 0,
        backAndForth: true,
        ...commonTransformDefaults,
        widthPct: 92,
        heightPct: 84,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        borderColor: "#a490c2",
        borderWidth: 1,
        cornerRadius: 16,
        ...commonTypographyDefaults,
        fontSize: 22,
        letterSpacing: 1.4,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.45,
        holdDuration: 0.4,
        exitDuration: 0.45,
        direction: "center",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Diagonal Reveal (3s / 90f) ────────────────────────────────
    {
      id: "ba-diagonal-reveal",
      name: "Diagonal Reveal",
      category: "Before & After",
      description: "Clean editorial diagonal clipping mask with optional accent edge, feathering, and motion blur.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any" },
        { key: "afterMedia", label: "After Source", accept: "any" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 3, backgroundStyle: "media" },
      parameterSchema: [
        { key: "title", label: "Optional Title", section: "content", type: "text" },
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(true),
        {
          key: "revealDirection",
          label: "Reveal Direction",
          section: "animation",
          type: "select",
          options: [
            { label: "Left \u2192 Right", value: "ltr" },
            { label: "Right \u2192 Left", value: "rtl" }
          ]
        },
        { key: "diagonalAngle", label: "Diagonal Angle", section: "appearance", type: "slider", min: -55, max: 55, step: 1, unit: "\xB0" },
        { key: "dividerWidth", label: "Accent Line Width", section: "appearance", type: "slider", min: 0, max: 14, step: 0.5, unit: "px" },
        { key: "dividerColor", label: "Accent Line Color", section: "appearance", type: "color" },
        { key: "dividerOpacity", label: "Accent Line Opacity", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "edgeFeather", label: "Edge Feathering", section: "appearance", type: "slider", min: 0, max: 20, step: 0.5, unit: "%" },
        { key: "motionBlur", label: "Motion Blur", section: "animation", type: "slider", min: 0, max: 16, step: 0.5, unit: "px" },
        { key: "startPct", label: "Start Reveal", section: "animation", type: "slider", min: -20, max: 100, step: 1, unit: "%" },
        { key: "endPct", label: "End Reveal", section: "animation", type: "slider", min: 0, max: 120, step: 1, unit: "%" },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        title: "",
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        beforeLabel: "RAW",
        afterLabel: "GRADED",
        revealDirection: "ltr",
        diagonalAngle: 18,
        dividerWidth: 3,
        dividerColor: "#ffffff",
        dividerOpacity: 0.92,
        edgeFeather: 0,
        motionBlur: 0,
        startPct: 8,
        endPct: 92,
        ...commonTransformDefaults,
        widthPct: 92,
        heightPct: 84,
        ...commonAppearanceDefaults,
        accentColor: "#7b61ff",
        borderWidth: 1,
        cornerRadius: 16,
        ...commonTypographyDefaults,
        fontSize: 21,
        letterSpacing: 1.6,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.35,
        holdDuration: 0.35,
        exitDuration: 0.35,
        direction: "center",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Circular Reveal (3.5s / 105f) ─────────────────────────────
    {
      id: "ba-circular-reveal",
      name: "Circular Reveal",
      category: "Before & After",
      description: "Expanding circle, ellipse, or rounded-rect mask supporting full reveals and magnifying windows.",
      schemaVersion: 2,
      defaultDurationInFrames: 105,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any" },
        { key: "afterMedia", label: "After Source", accept: "any" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 3.5, backgroundStyle: "media" },
      parameterSchema: [
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(true),
        {
          key: "shape",
          label: "Mask Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Circle", value: "circle" },
            { label: "Ellipse", value: "ellipse" },
            { label: "Rounded Rectangle", value: "roundedRect" }
          ]
        },
        { key: "originX", label: "Mask Origin X", section: "transform", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "originY", label: "Mask Origin Y", section: "transform", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "initialRadius", label: "Initial Radius", section: "animation", type: "slider", min: 0, max: 120, step: 1, unit: "%" },
        { key: "finalRadius", label: "Final Radius", section: "animation", type: "slider", min: 5, max: 140, step: 1, unit: "%" },
        { key: "circleBorderWidth", label: "Mask Border Width", section: "appearance", type: "slider", min: 0, max: 14, step: 0.5, unit: "px" },
        { key: "circleBorderColor", label: "Mask Border Color", section: "appearance", type: "color" },
        { key: "edgeSoftness", label: "Edge Softness", section: "appearance", type: "slider", min: 0, max: 35, step: 0.5, unit: "%" },
        { key: "invertMask", label: "Invert Mask", section: "appearance", type: "boolean" },
        {
          key: "magnification",
          label: "Magnification",
          section: "transform",
          type: "slider",
          min: 1,
          max: 2.5,
          step: 0.05,
          unit: "\xD7",
          description: "Zoom factor inside the revealing window for loupe comparisons"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        shape: "circle",
        originX: 50,
        originY: 50,
        initialRadius: 14,
        finalRadius: 96,
        circleBorderWidth: 3,
        circleBorderColor: "#ffffff",
        edgeSoftness: 0,
        invertMask: false,
        magnification: 1,
        ...commonTransformDefaults,
        widthPct: 92,
        heightPct: 84,
        ...commonAppearanceDefaults,
        accentColor: "#a490c2",
        borderWidth: 1,
        cornerRadius: 16,
        ...commonTypographyDefaults,
        fontSize: 21,
        letterSpacing: 1.4,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 3.5,
        entranceDuration: 0.35,
        holdDuration: 0.45,
        exitDuration: 0.35,
        direction: "center",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Floating Comparison Cards (5s / 150f) ─────────────────────
    {
      id: "ba-floating-cards",
      name: "Floating Comparison Cards",
      category: "Before & After",
      description: "Two independent rounded cards animating in with stagger and overshoot over a configurable canvas.",
      schemaVersion: 2,
      defaultDurationInFrames: 150,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any" },
        { key: "afterMedia", label: "After Source", accept: "any" }
      ],
      previewConfig: { posterFrameRatio: 0.56, durationSeconds: 5, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "title", label: "Optional Header", section: "content", type: "text" },
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(false),
        {
          key: "arrangement",
          label: "Card Arrangement",
          section: "transform",
          type: "select",
          options: [
            { label: "Side by Side (Horizontal)", value: "horizontal" },
            { label: "Stacked (Vertical)", value: "vertical" }
          ]
        },
        { key: "cardWidthPct", label: "Card Width", section: "transform", type: "slider", min: 25, max: 94, step: 1, unit: "%" },
        { key: "cardHeightPct", label: "Card Height", section: "transform", type: "slider", min: 25, max: 92, step: 1, unit: "%" },
        { key: "cardGap", label: "Card Gap", section: "transform", type: "slider", min: 0, max: 80, step: 2, unit: "px" },
        { key: "cardRotation", label: "Card Tilt Rotation", section: "transform", type: "slider", min: -16, max: 16, step: 0.5, unit: "\xB0" },
        {
          key: "entranceDirection",
          label: "Card Entrance Direction",
          section: "animation",
          type: "select",
          options: [
            { label: "Slide Up", value: "up" },
            { label: "Slide Down", value: "down" },
            { label: "Slide Left", value: "left" },
            { label: "Slide Right", value: "right" },
            { label: "Scale Pop", value: "scale" }
          ]
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        title: "",
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        labelPosition: "bottom",
        arrangement: "horizontal",
        cardWidthPct: 45,
        cardHeightPct: 76,
        cardGap: 26,
        cardRotation: -1.5,
        entranceDirection: "up",
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        bgColor: "#1b1228",
        bgOpacity: 0.92,
        borderColor: "#a490c2",
        borderWidth: 1,
        cornerRadius: 20,
        shadowStrength: 0.65,
        ...commonTypographyDefaults,
        fontSize: 22,
        letterSpacing: 1.5,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 5,
        entranceDuration: 0.85,
        holdDuration: 3.4,
        exitDuration: 0.75,
        stagger: 0.22,
        easing: "overshoot",
        overshoot: 0.35
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Scan Reveal (3s / 90f) ────────────────────────────────────
    {
      id: "ba-scan-reveal",
      name: "Scan Reveal",
      category: "Before & After",
      description: "Clean horizontal or vertical scanning line with soft highlight, pass count, and optional subtle grid.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any" },
        { key: "afterMedia", label: "After Source", accept: "any" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 3, backgroundStyle: "media" },
      parameterSchema: [
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(true),
        {
          key: "scanDirection",
          label: "Scan Direction",
          section: "animation",
          type: "select",
          options: [
            { label: "Left \u2192 Right", value: "left-right" },
            { label: "Right \u2192 Left", value: "right-left" },
            { label: "Top \u2192 Bottom", value: "top-bottom" },
            { label: "Bottom \u2192 Top", value: "bottom-top" }
          ]
        },
        { key: "scanLineWidth", label: "Scan Line Width", section: "appearance", type: "slider", min: 1, max: 14, step: 0.5, unit: "px" },
        { key: "scanLineColor", label: "Scan Line Color", section: "appearance", type: "color" },
        { key: "glowColor", label: "Highlight Glow Color", section: "appearance", type: "color" },
        { key: "glowIntensity", label: "Glow Intensity", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "edgeSoftness", label: "Edge Softness", section: "appearance", type: "slider", min: 0, max: 25, step: 0.5, unit: "%" },
        { key: "scanSpeed", label: "Scan Speed", section: "animation", type: "slider", min: 0.5, max: 2.5, step: 0.1, unit: "\xD7" },
        { key: "scanPasses", label: "Scan Passes", section: "animation", type: "slider", min: 1, max: 4, step: 1 },
        { key: "showGridOverlay", label: "Subtle Grid Overlay", section: "appearance", type: "boolean" },
        {
          key: "gridOpacity",
          label: "Grid Opacity",
          section: "appearance",
          type: "slider",
          min: 0.02,
          max: 0.5,
          step: 0.02,
          showWhen: { key: "showGridOverlay", equals: true }
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        scanDirection: "left-right",
        scanLineWidth: 3,
        scanLineColor: "#ffffff",
        glowColor: "#a490c2",
        glowIntensity: 0.42,
        edgeSoftness: 5,
        scanSpeed: 1,
        scanPasses: 1,
        showGridOverlay: false,
        gridOpacity: 0.14,
        ...commonTransformDefaults,
        widthPct: 92,
        heightPct: 84,
        ...commonAppearanceDefaults,
        accentColor: "#a490c2",
        borderWidth: 1,
        cornerRadius: 16,
        ...commonTypographyDefaults,
        fontSize: 21,
        letterSpacing: 1.4,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.3,
        holdDuration: 0.3,
        exitDuration: 0.3,
        direction: "center",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Transformation (4s / 120f) ────────────────────────────────
    {
      id: "ba-transformation",
      name: "Transformation",
      category: "Before & After",
      description: "Full-frame Before to After blend with crossfade, subtle blur, zoom, and animated label swap.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "composition", allowedTrackTypes: ["motion"] },
      mediaSlots: [
        { key: "beforeMedia", label: "Before Source", accept: "any" },
        { key: "afterMedia", label: "After Source", accept: "any" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        ...buildMediaTransformFields("before"),
        ...buildMediaTransformFields("after"),
        ...buildLabelFields(true),
        {
          key: "labelAnimation",
          label: "Label Animation",
          section: "animation",
          type: "select",
          options: [
            { label: "Slide Swap", value: "slide" },
            { label: "Fade Only", value: "fade" },
            { label: "Scale Swap", value: "scale" }
          ]
        },
        { key: "crossfadeDuration", label: "Crossfade Duration", section: "animation", type: "slider", min: 0.2, max: 3, step: 0.05, unit: "s" },
        { key: "transitionMidpoint", label: "Transition Midpoint", section: "animation", type: "slider", min: 0.15, max: 0.85, step: 0.02 },
        { key: "blurIntensity", label: "Transition Blur", section: "appearance", type: "slider", min: 0, max: 28, step: 1, unit: "px" },
        { key: "zoomAmount", label: "Transition Zoom", section: "transform", type: "slider", min: 1, max: 1.45, step: 0.01, unit: "\xD7" },
        { key: "flashEnabled", label: "Background Flash", section: "appearance", type: "boolean" },
        {
          key: "flashColor",
          label: "Flash Color",
          section: "appearance",
          type: "color",
          showWhen: { key: "flashEnabled", equals: true }
        },
        {
          key: "flashIntensity",
          label: "Flash Intensity",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 1,
          step: 0.05,
          showWhen: { key: "flashEnabled", equals: true }
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        ...BEFORE_AFTER_MEDIA_DEFAULTS,
        ...BEFORE_AFTER_LABEL_DEFAULTS,
        labelAnimation: "slide",
        crossfadeDuration: 1.1,
        transitionMidpoint: 0.5,
        blurIntensity: 10,
        zoomAmount: 1.08,
        flashEnabled: false,
        flashColor: "#ffffff",
        flashIntensity: 0.45,
        ...commonTransformDefaults,
        widthPct: 92,
        heightPct: 84,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        borderWidth: 1,
        cornerRadius: 16,
        ...commonTypographyDefaults,
        fontSize: 22,
        letterSpacing: 1.4,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.4,
        holdDuration: 0.5,
        exitDuration: 0.4,
        direction: "center",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
}

// src/presets/calloutDefinitions.ts
var CALLOUT_EASING_OPTIONS = [
  { label: "Linear", value: "linear" },
  { label: "Ease Out Cubic", value: "easeOutCubic" },
  { label: "Ease In Out Cubic", value: "easeInOutCubic" },
  { label: "Ease Out", value: "easeOut" },
  { label: "Overshoot", value: "overshoot" },
  { label: "Spring", value: "spring" },
  { label: "Bounce", value: "bounce" }
];
function createCalloutPresets(shared) {
  const {
    buildAppearanceFields: buildAppearanceFields2,
    commonAppearanceDefaults,
    buildTypographyFields: buildTypographyFields2,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  const baseOverlayTransform = () => [
    { key: "scale", label: "Global Scale", section: "transform", type: "slider", min: 0.4, max: 2, step: 0.02, unit: "\xD7" },
    { key: "opacity", label: "Opacity", section: "transform", type: "slider", min: 0, max: 1, step: 0.02 }
  ];
  return [
    // ── Preset 01 — Connected Line Callout (4s / 120f) ────────────────────────
    {
      id: "callout-connected-line",
      name: "Connected Line Callout",
      category: "Animated Callouts",
      description: "Anchor dot, animated straight/elbow/curved connector, and clean masked title + description.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.56, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "title", label: "Title", section: "content", type: "text" },
        { key: "description", label: "Description", section: "content", type: "textarea" },
        { key: "anchorX", label: "Anchor X", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        { key: "anchorY", label: "Anchor Y", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        { key: "labelX", label: "Label X", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        { key: "labelY", label: "Label Y", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        {
          key: "connectorStyle",
          label: "Connector Style",
          section: "appearance",
          type: "select",
          options: [
            { label: "Elbow (Orthogonal)", value: "elbow" },
            { label: "Straight", value: "straight" },
            { label: "Curved", value: "curved" }
          ]
        },
        { key: "lineThickness", label: "Line Thickness", section: "appearance", type: "slider", min: 1, max: 10, step: 0.5, unit: "px" },
        { key: "lineColor", label: "Line Color", section: "appearance", type: "color" },
        {
          key: "dashPattern",
          label: "Dash Pattern",
          section: "appearance",
          type: "select",
          options: [
            { label: "Solid", value: "solid" },
            { label: "Dashed", value: "dashed" },
            { label: "Dotted", value: "dotted" }
          ]
        },
        {
          key: "anchorShape",
          label: "Anchor Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Circle", value: "circle" },
            { label: "Ring", value: "ring" },
            { label: "Diamond", value: "diamond" },
            { label: "Square", value: "square" }
          ]
        },
        { key: "anchorSize", label: "Anchor Size", section: "appearance", type: "slider", min: 6, max: 32, step: 1, unit: "px" },
        { key: "showLabelBg", label: "Label Background", section: "appearance", type: "boolean" },
        { key: "textSpacing", label: "Text Spacing", section: "typography", type: "slider", min: 0, max: 20, step: 1, unit: "px" },
        { key: "drawDuration", label: "Line Draw Duration", section: "animation", type: "slider", min: 0.15, max: 2, step: 0.05, unit: "s" },
        {
          key: "entranceSequence",
          label: "Entrance Sequence",
          section: "animation",
          type: "select",
          options: [
            { label: "Dot \u2192 Line \u2192 Text", value: "sequential" },
            { label: "Line & Text Together", value: "overlap" }
          ]
        },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        title: "Key Feature Detail",
        description: "Clean precision highlight with vector leader line.",
        anchorX: 30,
        anchorY: 58,
        labelX: 62,
        labelY: 28,
        connectorStyle: "elbow",
        lineThickness: 2.5,
        lineColor: "#ffffff",
        dashPattern: "solid",
        anchorShape: "ring",
        anchorSize: 14,
        showLabelBg: true,
        textSpacing: 4,
        drawDuration: 0.65,
        entranceSequence: "sequential",
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        bgColor: "#0f172a",
        bgOpacity: 0.78,
        borderColor: "#ffffff",
        borderWidth: 1,
        cornerRadius: 8,
        backdropBlur: 10,
        shadowStrength: 0.4,
        ...commonTypographyDefaults,
        fontSize: 24,
        fontWeight: "700",
        letterSpacing: -0.2,
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.75,
        holdDuration: 2.75,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Hand-Drawn Arrow (2.5s / 75f) ─────────────────────────────
    {
      id: "callout-hand-drawn-arrow",
      name: "Hand-Drawn Arrow",
      category: "Animated Callouts",
      description: "Progressive stroke-reveal arrow supporting geometric curves and organic hand-drawn styles.",
      schemaVersion: 2,
      defaultDurationInFrames: 75,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.62, durationSeconds: 2.5, backgroundStyle: "media" },
      parameterSchema: [
        { key: "labelText", label: "Optional Label", section: "content", type: "text" },
        { key: "startX", label: "Start X", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        { key: "startY", label: "Start Y", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        { key: "ctrlX", label: "Curve Control X", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        { key: "ctrlY", label: "Curve Control Y", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        { key: "endX", label: "End X", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        { key: "endY", label: "End Y", section: "transform", type: "slider", min: 2, max: 98, step: 0.5, unit: "%" },
        {
          key: "arrowStyle",
          label: "Arrowhead Style",
          section: "appearance",
          type: "select",
          options: [
            { label: "Open Chevron", value: "open" },
            { label: "Filled Triangle", value: "triangle" },
            { label: "Sketch Double", value: "sketch" },
            { label: "Circle Tip", value: "dot" }
          ]
        },
        { key: "arrowSize", label: "Arrowhead Size", section: "appearance", type: "slider", min: 10, max: 44, step: 1, unit: "px" },
        { key: "strokeWidth", label: "Stroke Width", section: "appearance", type: "slider", min: 1.5, max: 14, step: 0.5, unit: "px" },
        { key: "strokeColor", label: "Stroke Color", section: "appearance", type: "color" },
        { key: "roughness", label: "Hand-Drawn Roughness", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "enableBounce", label: "Bounce After Draw", section: "animation", type: "boolean" },
        { key: "drawDuration", label: "Draw Duration", section: "animation", type: "slider", min: 0.15, max: 2, step: 0.05, unit: "s" },
        {
          key: "loopBehavior",
          label: "Loop Behavior",
          section: "animation",
          type: "select",
          options: [
            { label: "Play Once", value: "none" },
            { label: "Repeat Draw", value: "repeat" },
            { label: "Subtle Pulse", value: "pulse" }
          ]
        },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        labelText: "",
        startX: 20,
        startY: 28,
        ctrlX: 38,
        ctrlY: 16,
        endX: 58,
        endY: 56,
        arrowStyle: "open",
        arrowSize: 22,
        strokeWidth: 4,
        strokeColor: "#fbbf24",
        roughness: 0.45,
        enableBounce: true,
        drawDuration: 0.75,
        loopBehavior: "none",
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#fbbf24",
        shadowStrength: 0.45,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 2.5,
        entranceDuration: 0.75,
        holdDuration: 1.3,
        exitDuration: 0.45,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Pulse Marker (4s / 120f) ──────────────────────────────────
    {
      id: "callout-pulse-marker",
      name: "Pulse Marker",
      category: "Animated Callouts",
      description: "Clean target dot emitting concentric expanding rings with optional side label.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.45, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "showLabel", label: "Show Label", section: "content", type: "boolean" },
        { key: "labelText", label: "Label Text", section: "content", type: "text", showWhen: { key: "showLabel", equals: true } },
        {
          key: "labelSide",
          label: "Label Position",
          section: "content",
          type: "select",
          showWhen: { key: "showLabel", equals: true },
          options: [
            { label: "Right", value: "right" },
            { label: "Left", value: "left" },
            { label: "Top", value: "top" },
            { label: "Bottom", value: "bottom" }
          ]
        },
        { key: "targetX", label: "Target X", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        { key: "targetY", label: "Target Y", section: "transform", type: "slider", min: 4, max: 96, step: 0.5, unit: "%" },
        { key: "dotSize", label: "Dot Size", section: "appearance", type: "slider", min: 6, max: 32, step: 1, unit: "px" },
        { key: "ringCount", label: "Ring Count", section: "appearance", type: "slider", min: 1, max: 5, step: 1 },
        { key: "ringWidth", label: "Ring Width", section: "appearance", type: "slider", min: 1, max: 8, step: 0.5, unit: "px" },
        { key: "expansionRadius", label: "Expansion Radius", section: "appearance", type: "slider", min: 24, max: 180, step: 4, unit: "px" },
        { key: "dotColor", label: "Dot Color", section: "appearance", type: "color" },
        { key: "ringColor", label: "Ring Color", section: "appearance", type: "color" },
        { key: "pulseOpacity", label: "Pulse Opacity", section: "appearance", type: "slider", min: 0.1, max: 1, step: 0.05 },
        { key: "pulseFrequency", label: "Pulse Frequency", section: "animation", type: "slider", min: 0.3, max: 2.5, step: 0.1, unit: "Hz" },
        { key: "pulseEasing", label: "Pulse Easing", section: "animation", type: "select", options: CALLOUT_EASING_OPTIONS },
        { key: "loopCount", label: "Loop Count (0 = \u221E)", section: "animation", type: "slider", min: 0, max: 8, step: 1 },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        showLabel: true,
        labelText: "TAP HERE",
        labelSide: "right",
        targetX: 50,
        targetY: 50,
        dotSize: 14,
        ringCount: 3,
        ringWidth: 2.5,
        expansionRadius: 68,
        dotColor: "#ffffff",
        ringColor: "#38bdf8",
        pulseOpacity: 0.85,
        pulseFrequency: 0.9,
        pulseEasing: "easeOutCubic",
        loopCount: 0,
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgColor: "#0f172a",
        bgOpacity: 0.82,
        cornerRadius: 8,
        ...commonTypographyDefaults,
        fontSize: 18,
        fontWeight: "700",
        letterSpacing: 1.2,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.35,
        holdDuration: 3.25,
        exitDuration: 0.4
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Magnifying Lens (4s / 120f) ───────────────────────────────
    {
      id: "callout-magnifying-lens",
      name: "Magnifying Lens",
      category: "Animated Callouts",
      description: "Optical magnified view of the actual underlying video frame with optional leader connector.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.52, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "labelText", label: "Optional Label", section: "content", type: "text" },
        { key: "targetX", label: "Sample Target X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "targetY", label: "Sample Target Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "lensX", label: "Lens Display X", section: "transform", type: "slider", min: 8, max: 92, step: 0.5, unit: "%" },
        { key: "lensY", label: "Lens Display Y", section: "transform", type: "slider", min: 8, max: 92, step: 0.5, unit: "%" },
        { key: "magnification", label: "Magnification", section: "transform", type: "slider", min: 1.2, max: 4, step: 0.1, unit: "\xD7" },
        { key: "lensSize", label: "Lens Size", section: "transform", type: "slider", min: 90, max: 360, step: 4, unit: "px" },
        {
          key: "lensShape",
          label: "Lens Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Circle", value: "circle" },
            { label: "Rounded Square", value: "roundedRect" }
          ]
        },
        { key: "lensBorderWidth", label: "Border Width", section: "appearance", type: "slider", min: 0, max: 12, step: 0.5, unit: "px" },
        { key: "lensBorderColor", label: "Border Color", section: "appearance", type: "color" },
        { key: "showConnector", label: "Show Connector Line", section: "appearance", type: "boolean" },
        { key: "bgDimOpacity", label: "Background Dimming", section: "appearance", type: "slider", min: 0, max: 0.8, step: 0.05 },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        labelText: "2.2\xD7 DETAIL",
        targetX: 38,
        targetY: 66,
        lensX: 66,
        lensY: 36,
        magnification: 2.2,
        lensSize: 196,
        lensShape: "circle",
        lensBorderWidth: 3.5,
        lensBorderColor: "#ffffff",
        showConnector: true,
        bgDimOpacity: 0.28,
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        bgColor: "#0f172a",
        bgOpacity: 0.78,
        cornerRadius: 22,
        shadowStrength: 0.75,
        ...commonTypographyDefaults,
        fontSize: 15,
        fontWeight: "700",
        letterSpacing: 1.4,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.55,
        holdDuration: 2.95,
        exitDuration: 0.5,
        easing: "overshoot",
        overshoot: 0.28
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Spotlight Highlight (4s / 120f) ───────────────────────────
    {
      id: "callout-spotlight-highlight",
      name: "Spotlight Highlight",
      category: "Animated Callouts",
      description: "Dims the underlying video outside a feathered rectangular, circular, or elliptical spotlight.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.52, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "labelText", label: "Explanatory Label", section: "content", type: "text" },
        {
          key: "labelPlacement",
          label: "Label Placement",
          section: "content",
          type: "select",
          options: [
            { label: "Below Spotlight", value: "bottom" },
            { label: "Above Spotlight", value: "top" },
            { label: "Hidden", value: "hidden" }
          ]
        },
        { key: "focusX", label: "Focus X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "focusY", label: "Focus Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "focusWidth", label: "Focus Width", section: "transform", type: "slider", min: 8, max: 85, step: 1, unit: "%" },
        { key: "focusHeight", label: "Focus Height", section: "transform", type: "slider", min: 8, max: 85, step: 1, unit: "%" },
        {
          key: "shape",
          label: "Spotlight Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Rounded Rectangle", value: "rect" },
            { label: "Circle", value: "circle" },
            { label: "Ellipse", value: "ellipse" }
          ]
        },
        { key: "spotCornerRadius", label: "Corner Radius", section: "appearance", type: "slider", min: 0, max: 64, step: 1, unit: "px" },
        { key: "overlayColor", label: "Overlay Color", section: "appearance", type: "color" },
        { key: "overlayOpacity", label: "Overlay Opacity", section: "appearance", type: "slider", min: 0.1, max: 0.92, step: 0.02 },
        { key: "feather", label: "Mask Feathering", section: "appearance", type: "slider", min: 0, max: 32, step: 1, unit: "px" },
        { key: "bgBlur", label: "Background Blur", section: "appearance", type: "slider", min: 0, max: 20, step: 1, unit: "px" },
        { key: "spotBorderWidth", label: "Border Width", section: "appearance", type: "slider", min: 0, max: 8, step: 0.5, unit: "px" },
        { key: "spotBorderColor", label: "Border Color", section: "appearance", type: "color" },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        labelText: "Focus Area",
        labelPlacement: "bottom",
        focusX: 44,
        focusY: 56,
        focusWidth: 32,
        focusHeight: 34,
        shape: "rect",
        spotCornerRadius: 16,
        overlayColor: "#07090f",
        overlayOpacity: 0.68,
        feather: 0,
        bgBlur: 0,
        spotBorderWidth: 2,
        spotBorderColor: "#ffffff",
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#7c6bf5",
        bgColor: "#0f172a",
        bgOpacity: 0.85,
        cornerRadius: 8,
        ...commonTypographyDefaults,
        fontSize: 19,
        fontWeight: "600",
        letterSpacing: 0.4,
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.55,
        holdDuration: 2.95,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Numbered Feature Marker (3s / 90f) ────────────────────────
    {
      id: "callout-numbered-marker",
      name: "Numbered Feature Marker",
      category: "Animated Callouts",
      description: "Numbered badge scaling in with overshoot followed by optional connector and feature note.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.55, durationSeconds: 3, backgroundStyle: "media" },
      parameterSchema: [
        { key: "badgeText", label: "Number / Character", section: "content", type: "text" },
        { key: "title", label: "Feature Title", section: "content", type: "text" },
        { key: "description", label: "Description", section: "content", type: "textarea" },
        { key: "anchorX", label: "Badge X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "anchorY", label: "Badge Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "labelX", label: "Label X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "labelY", label: "Label Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        {
          key: "badgeShape",
          label: "Badge Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Circle", value: "circle" },
            { label: "Rounded Square", value: "rounded" },
            { label: "Square", value: "square" },
            { label: "Diamond", value: "diamond" }
          ]
        },
        { key: "badgeSize", label: "Badge Size", section: "appearance", type: "slider", min: 26, max: 84, step: 2, unit: "px" },
        { key: "badgeFill", label: "Badge Fill", section: "appearance", type: "color" },
        { key: "badgeBorderColor", label: "Badge Border Color", section: "appearance", type: "color" },
        { key: "badgeBorderWidth", label: "Badge Border Width", section: "appearance", type: "slider", min: 0, max: 8, step: 0.5, unit: "px" },
        { key: "badgeTextColor", label: "Badge Text Color", section: "typography", type: "color" },
        { key: "showConnector", label: "Show Connector", section: "appearance", type: "boolean" },
        { key: "connectorColor", label: "Connector Color", section: "appearance", type: "color", showWhen: { key: "showConnector", equals: true } },
        { key: "staggerDelay", label: "Entrance Stagger", section: "animation", type: "slider", min: 0, max: 0.8, step: 0.05, unit: "s" },
        { key: "bounceAmount", label: "Bounce Amount", section: "animation", type: "slider", min: 0, max: 1, step: 0.05 },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        badgeText: "1",
        title: "Primary Control",
        description: "Quick-access adjustment dial.",
        anchorX: 30,
        anchorY: 50,
        labelX: 54,
        labelY: 50,
        badgeShape: "circle",
        badgeSize: 48,
        badgeFill: "#4f46e5",
        badgeBorderColor: "#ffffff",
        badgeBorderWidth: 2.5,
        badgeTextColor: "#ffffff",
        showConnector: true,
        connectorColor: "#ffffff",
        staggerDelay: 0.22,
        bounceAmount: 0.45,
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#4f46e5",
        bgColor: "#0f172a",
        bgOpacity: 0.82,
        cornerRadius: 10,
        backdropBlur: 10,
        ...commonTypographyDefaults,
        fontSize: 22,
        fontWeight: "700",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.55,
        holdDuration: 2,
        exitDuration: 0.45,
        easing: "overshoot",
        overshoot: 0.45
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 07 — Floating Tooltip (4s / 120f) ──────────────────────────────
    {
      id: "callout-floating-tooltip",
      name: "Floating Tooltip",
      category: "Animated Callouts",
      description: "Polished tooltip card with pointer triangle, icon, heading, and subtle slide/scale entrance.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 4, backgroundStyle: "media" },
      parameterSchema: [
        { key: "heading", label: "Heading", section: "content", type: "text" },
        { key: "description", label: "Description", section: "content", type: "textarea" },
        { key: "iconText", label: "Icon / Emoji / Glyph", section: "content", type: "text" },
        { key: "iconSize", label: "Icon Size", section: "appearance", type: "slider", min: 14, max: 44, step: 1, unit: "px" },
        { key: "anchorX", label: "Anchor X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "anchorY", label: "Anchor Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "tooltipOffsetX", label: "Tooltip Offset X", section: "transform", type: "slider", min: -35, max: 35, step: 1, unit: "%" },
        { key: "tooltipOffsetY", label: "Tooltip Offset Y", section: "transform", type: "slider", min: -35, max: 35, step: 1, unit: "%" },
        {
          key: "pointerDirection",
          label: "Pointer Direction",
          section: "appearance",
          type: "select",
          options: [
            { label: "Bottom", value: "bottom" },
            { label: "Top", value: "top" },
            { label: "Left", value: "left" },
            { label: "Right", value: "right" },
            { label: "None", value: "none" }
          ]
        },
        { key: "cardWidth", label: "Card Width", section: "transform", type: "slider", min: 160, max: 520, step: 8, unit: "px" },
        { key: "cardPadding", label: "Padding", section: "appearance", type: "slider", min: 8, max: 34, step: 1, unit: "px" },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        heading: "Smart Tip",
        description: "Hover or click to inspect frame details cleanly.",
        iconText: "\u2726",
        iconSize: 22,
        anchorX: 50,
        anchorY: 64,
        tooltipOffsetX: 0,
        tooltipOffsetY: -18,
        pointerDirection: "bottom",
        cardWidth: 280,
        cardPadding: 16,
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#6366f1",
        bgColor: "#131622",
        bgOpacity: 0.92,
        borderColor: "#ffffff",
        borderWidth: 1,
        cornerRadius: 12,
        shadowStrength: 0.65,
        backdropBlur: 14,
        ...commonTypographyDefaults,
        fontSize: 20,
        fontWeight: "700",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.5,
        holdDuration: 3.05,
        exitDuration: 0.45,
        direction: "up",
        travelDistance: 18,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 08 — Focus Brackets (3s / 90f) ─────────────────────────────────
    {
      id: "callout-focus-brackets",
      name: "Focus Brackets",
      category: "Animated Callouts",
      description: "Four animated corner brackets locking onto a target rectangle with optional scan line and label.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.55, durationSeconds: 3, backgroundStyle: "media" },
      parameterSchema: [
        { key: "labelText", label: "Frame Label", section: "content", type: "text" },
        {
          key: "labelPlacement",
          label: "Label Position",
          section: "content",
          type: "select",
          options: [
            { label: "Above Frame", value: "top" },
            { label: "Below Frame", value: "bottom" },
            { label: "Hidden", value: "hidden" }
          ]
        },
        { key: "rectX", label: "Target X", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "rectY", label: "Target Y", section: "transform", type: "slider", min: 5, max: 95, step: 0.5, unit: "%" },
        { key: "rectWidth", label: "Target Width", section: "transform", type: "slider", min: 8, max: 88, step: 1, unit: "%" },
        { key: "rectHeight", label: "Target Height", section: "transform", type: "slider", min: 8, max: 88, step: 1, unit: "%" },
        { key: "bracketLength", label: "Bracket Length", section: "appearance", type: "slider", min: 14, max: 84, step: 2, unit: "px" },
        { key: "bracketThickness", label: "Bracket Thickness", section: "appearance", type: "slider", min: 1.5, max: 12, step: 0.5, unit: "px" },
        { key: "bracketRadius", label: "Corner Radius", section: "appearance", type: "slider", min: 0, max: 24, step: 1, unit: "px" },
        { key: "bracketColor", label: "Bracket Color", section: "appearance", type: "color" },
        { key: "startOffset", label: "Starting Offset", section: "animation", type: "slider", min: 0, max: 120, step: 4, unit: "px" },
        { key: "showScanLine", label: "Optional Scan Line", section: "appearance", type: "boolean" },
        { key: "animSpeed", label: "Animation Speed", section: "animation", type: "slider", min: 0.5, max: 2.5, step: 0.1, unit: "\xD7" },
        ...baseOverlayTransform(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        labelText: "TARGET LOCK",
        labelPlacement: "top",
        rectX: 50,
        rectY: 52,
        rectWidth: 36,
        rectHeight: 38,
        bracketLength: 32,
        bracketThickness: 3.5,
        bracketRadius: 6,
        bracketColor: "#ffffff",
        startOffset: 44,
        showScanLine: false,
        animSpeed: 1,
        scale: 1,
        opacity: 1,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgColor: "#0f172a",
        bgOpacity: 0.78,
        cornerRadius: 6,
        shadowStrength: 0.45,
        ...commonTypographyDefaults,
        fontSize: 16,
        fontWeight: "700",
        letterSpacing: 1.8,
        textTransform: "uppercase",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.55,
        holdDuration: 2,
        exitDuration: 0.45,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
}

// src/presets/quoteDefinitions.ts
var TEXT_DIRECTION_OPTIONS = [
  { label: "Auto (Detect Persian / Arabic)", value: "auto" },
  { label: "Left to Right (LTR)", value: "ltr" },
  { label: "Right to Left (RTL)", value: "rtl" }
];
var REVEAL_DIRECTION_OPTIONS = [
  { label: "Slide Up", value: "up" },
  { label: "Slide Down", value: "down" },
  { label: "From Left", value: "left" },
  { label: "From Right", value: "right" }
];
function buildMultilingualContentFields() {
  return [
    {
      key: "quoteText",
      label: "Quotation Text",
      section: "content",
      type: "textarea",
      description: "Supports multiline breaks, emojis, and RTL scripts (Persian / Arabic)."
    },
    { key: "author", label: "Author Name (Optional)", section: "content", type: "text" },
    { key: "authorRole", label: "Author Role / Source (Optional)", section: "content", type: "text" },
    {
      key: "textDirection",
      label: "Text Direction",
      section: "content",
      type: "select",
      options: TEXT_DIRECTION_OPTIONS
    }
  ];
}
function buildQuoteExtraTypographyFields() {
  return [
    {
      key: "autoFontSize",
      label: "Auto-Fit Font Size",
      section: "typography",
      type: "boolean",
      description: "Automatically scales quotation font size based on length & line count."
    },
    // Author Typography
    {
      key: "authorFontFamily",
      label: "Author Font Family",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "authorFontWeight",
      label: "Author Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "authorFontSize",
      label: "Author Font Size",
      section: "typography",
      type: "slider",
      min: 10,
      max: 48,
      step: 1,
      unit: "px"
    },
    { key: "authorColor", label: "Author Color", section: "typography", type: "color" },
    {
      key: "authorLetterSpacing",
      label: "Author Letter Spacing",
      section: "typography",
      type: "slider",
      min: -2,
      max: 8,
      step: 0.25,
      unit: "px"
    },
    // Source / Role Typography
    {
      key: "sourceFontFamily",
      label: "Source Font Family",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "sourceFontWeight",
      label: "Source Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "sourceFontSize",
      label: "Source Font Size",
      section: "typography",
      type: "slider",
      min: 9,
      max: 36,
      step: 1,
      unit: "px"
    },
    { key: "sourceColor", label: "Source Color", section: "typography", type: "color" },
    {
      key: "sourceLetterSpacing",
      label: "Source Letter Spacing",
      section: "typography",
      type: "slider",
      min: -2,
      max: 8,
      step: 0.25,
      unit: "px"
    }
  ];
}
var COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS = {
  autoFontSize: true,
  authorFontFamily: "Inter, system-ui, -apple-system, sans-serif",
  authorFontWeight: "700",
  authorFontSize: 20,
  authorColor: "#f4f2ff",
  authorLetterSpacing: 0.2,
  sourceFontFamily: "Inter, system-ui, -apple-system, sans-serif",
  sourceFontWeight: "400",
  sourceFontSize: 15,
  sourceColor: "#cbd5e1",
  sourceLetterSpacing: 0.1
};
function createQuotePresets(shared) {
  const {
    buildTransformFields: buildTransformFields2,
    commonTransformDefaults,
    buildAppearanceFields: buildAppearanceFields2,
    commonAppearanceDefaults,
    buildTypographyFields: buildTypographyFields2,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  return [
    // ── Preset 01 — Editorial Quote (6s / 180f) ───────────────────────────────
    {
      id: "quote-editorial-card",
      name: "Editorial Quote",
      category: "Quote Animation",
      description: "Bold editorial composition with oversized quotation mark, line-by-line masked reveal, and staggered author attribution.",
      schemaVersion: 2,
      defaultDurationInFrames: 180,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.52, durationSeconds: 6, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        { key: "showQuoteMark", label: "Show Quotation Mark", section: "appearance", type: "boolean" },
        {
          key: "quoteMarkSize",
          label: "Quote Mark Size",
          section: "appearance",
          type: "slider",
          min: 48,
          max: 260,
          step: 4,
          unit: "px",
          showWhen: { key: "showQuoteMark", equals: true }
        },
        {
          key: "quoteMarkColor",
          label: "Quote Mark Color",
          section: "appearance",
          type: "color",
          showWhen: { key: "showQuoteMark", equals: true }
        },
        {
          key: "quoteMarkPosition",
          label: "Quote Mark Position",
          section: "appearance",
          type: "select",
          showWhen: { key: "showQuoteMark", equals: true },
          options: [
            { label: "Top Start", value: "top-start" },
            { label: "Top Center", value: "top-center" },
            { label: "Oversized Overlap", value: "overlap" },
            { label: "Floating Side", value: "side" }
          ]
        },
        {
          key: "revealDirection",
          label: "Line Reveal Direction",
          section: "animation",
          type: "select",
          options: REVEAL_DIRECTION_OPTIONS
        },
        {
          key: "revealStagger",
          label: "Line Reveal Stagger",
          section: "animation",
          type: "slider",
          min: 0.04,
          max: 0.5,
          step: 0.02,
          unit: "s"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "Great editing is invisible \u2014\nit lets the story breathe\nwith rhythm and intent.",
        author: "Maya Lin",
        authorRole: "Creative Director \xB7 Studio Notes",
        textDirection: "auto",
        showQuoteMark: true,
        quoteMarkSize: 132,
        quoteMarkColor: "#c4b5fd",
        quoteMarkPosition: "top-start",
        revealDirection: "up",
        revealStagger: 0.16,
        ...commonTransformDefaults,
        widthPct: 78,
        heightPct: 68,
        ...commonAppearanceDefaults,
        accentColor: "#c4b5fd",
        bgColor: "#12101e",
        bgOpacity: 0.88,
        borderColor: "#a490c2",
        borderWidth: 1,
        cornerRadius: 20,
        backdropBlur: 14,
        shadowStrength: 0.55,
        ...commonTypographyDefaults,
        fontFamily: '"Playfair Display", Georgia, "Noto Naskh Arabic", serif',
        fontWeight: "600",
        fontSize: 40,
        lineHeight: 1.28,
        letterSpacing: -0.3,
        textAlign: "left",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontSize: 21,
        authorColor: "#e9d5ff",
        sourceFontSize: 14,
        sourceColor: "#cbd5e1",
        ...commonAnimationDefaults,
        totalDuration: 6,
        entranceDuration: 1.1,
        holdDuration: 4.1,
        exitDuration: 0.8,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Typewriter Quote (6s / 180f) ──────────────────────────────
    {
      id: "quote-typewriter",
      name: "Typewriter Quote",
      category: "Quote Animation",
      description: "Grapheme-aware character reveal preserving emojis and Persian/Arabic shaping with stable line wrapping and blinking cursor.",
      schemaVersion: 2,
      defaultDurationInFrames: 180,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.68, durationSeconds: 6, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        {
          key: "typingSpeed",
          label: "Typing Speed",
          section: "animation",
          type: "slider",
          min: 6,
          max: 60,
          step: 1,
          unit: "ch/s"
        },
        {
          key: "typingDelay",
          label: "Start Delay",
          section: "animation",
          type: "slider",
          min: 0,
          max: 2,
          step: 0.05,
          unit: "s"
        },
        {
          key: "punctuationPauses",
          label: "Pause at Punctuation",
          section: "animation",
          type: "boolean"
        },
        {
          key: "pauseDurationSec",
          label: "Punctuation Pause",
          section: "animation",
          type: "slider",
          min: 0.05,
          max: 0.8,
          step: 0.05,
          unit: "s",
          showWhen: { key: "punctuationPauses", equals: true }
        },
        { key: "showCursor", label: "Show Cursor", section: "appearance", type: "boolean" },
        {
          key: "cursorStyle",
          label: "Cursor Style",
          section: "appearance",
          type: "select",
          showWhen: { key: "showCursor", equals: true },
          options: [
            { label: "Vertical Bar ( | )", value: "bar" },
            { label: "Solid Block ( \u2588 )", value: "block" },
            { label: "Underscore ( _ )", value: "underscore" }
          ]
        },
        {
          key: "cursorSize",
          label: "Cursor Width / Size",
          section: "appearance",
          type: "slider",
          min: 2,
          max: 24,
          step: 1,
          unit: "px",
          showWhen: { key: "showCursor", equals: true }
        },
        {
          key: "cursorColor",
          label: "Cursor Color",
          section: "appearance",
          type: "color",
          showWhen: { key: "showCursor", equals: true }
        },
        {
          key: "cursorBlinkHz",
          label: "Cursor Blink Speed",
          section: "animation",
          type: "slider",
          min: 0.5,
          max: 4,
          step: 0.25,
          unit: "Hz",
          showWhen: { key: "showCursor", equals: true }
        },
        {
          key: "cursorAfterComplete",
          label: "Cursor After Typing",
          section: "animation",
          type: "select",
          showWhen: { key: "showCursor", equals: true },
          options: [
            { label: "Keep Blinking", value: "blink" },
            { label: "Stay Solid", value: "solid" },
            { label: "Hide", value: "hide" }
          ]
        },
        {
          key: "authorRevealAnim",
          label: "Author Reveal Animation",
          section: "animation",
          type: "select",
          options: [
            { label: "Soft Fade", value: "fade" },
            { label: "Slide Up", value: "slide" },
            { label: "Clip Mask", value: "mask" }
          ]
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "Details are not the details.\nThey make the design.",
        author: "Charles Eames",
        authorRole: "Architect & Designer",
        textDirection: "auto",
        typingSpeed: 20,
        typingDelay: 0.25,
        punctuationPauses: true,
        pauseDurationSec: 0.22,
        showCursor: true,
        cursorStyle: "bar",
        cursorSize: 3,
        cursorColor: "#a78bfa",
        cursorBlinkHz: 1.5,
        cursorAfterComplete: "blink",
        authorRevealAnim: "slide",
        ...commonTransformDefaults,
        widthPct: 78,
        heightPct: 58,
        ...commonAppearanceDefaults,
        accentColor: "#a78bfa",
        bgColor: "#0f111a",
        bgOpacity: 0.88,
        borderColor: "#64748b",
        borderWidth: 1,
        cornerRadius: 16,
        backdropBlur: 12,
        ...commonTypographyDefaults,
        fontFamily: '"JetBrains Mono", "Vazirmatn", ui-monospace, monospace',
        fontWeight: "500",
        fontSize: 32,
        lineHeight: 1.48,
        letterSpacing: 0,
        textAlign: "left",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontSize: 18,
        authorColor: "#c4b5fd",
        sourceFontSize: 13,
        sourceColor: "#94a3b8",
        ...commonAnimationDefaults,
        totalDuration: 6,
        entranceDuration: 0.35,
        holdDuration: 5.05,
        exitDuration: 0.6,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Highlight Quote (5s / 150f) ───────────────────────────────
    {
      id: "quote-highlight",
      name: "Highlight Quote",
      category: "Quote Animation",
      description: "Reveals the quote, then animates aligned marker strokes behind selected words or phrases across wrapped lines.",
      schemaVersion: 2,
      defaultDurationInFrames: 150,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.62, durationSeconds: 5, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        {
          key: "highlightPhrases",
          label: "Highlighted Words / Phrases",
          section: "content",
          type: "textarea",
          placeholder: "Comma or newline separated phrases",
          description: "Matches words case-insensitively and stays aligned across wrapping & RTL."
        },
        {
          key: "highlightColors",
          label: "Highlight Colors",
          section: "appearance",
          type: "text",
          placeholder: "#fde047, #a78bfa, #38bdf8",
          description: "Comma-separated hex colors cycled per highlighted phrase."
        },
        {
          key: "highlightStyle",
          label: "Stroke Style",
          section: "appearance",
          type: "select",
          options: [
            { label: "Clean Bar", value: "clean" },
            { label: "Marker Highlighter", value: "marker" },
            { label: "Accent Underline", value: "underline" }
          ]
        },
        {
          key: "highlightHeight",
          label: "Highlight Height",
          section: "appearance",
          type: "slider",
          min: 10,
          max: 100,
          step: 2,
          unit: "%"
        },
        {
          key: "highlightPadding",
          label: "Highlight Padding",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 14,
          step: 1,
          unit: "px"
        },
        {
          key: "highlightRadius",
          label: "Highlight Corner Radius",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 16,
          step: 1,
          unit: "px"
        },
        {
          key: "highlightTextColor",
          label: "Highlighted Text Color",
          section: "typography",
          type: "color"
        },
        {
          key: "highlightDrawSpeed",
          label: "Highlight Draw Duration",
          section: "animation",
          type: "slider",
          min: 0.2,
          max: 2,
          step: 0.05,
          unit: "s"
        },
        {
          key: "highlightSequence",
          label: "Highlight Sequence",
          section: "animation",
          type: "select",
          options: [
            { label: "Sequential (One by One)", value: "sequential" },
            { label: "Simultaneous", value: "simultaneous" }
          ]
        },
        {
          key: "textRevealAnim",
          label: "Quote Reveal Animation",
          section: "animation",
          type: "select",
          options: [
            { label: "Soft Fade", value: "fade" },
            { label: "Slide Up", value: "slideUp" },
            { label: "Clip Mask", value: "mask" }
          ]
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "Good storytelling turns complex ideas into memorable moments people want to share.",
        author: "Sarah Jenkins",
        authorRole: "Executive Producer",
        textDirection: "auto",
        highlightPhrases: "complex ideas, memorable moments",
        highlightColors: "#fde047, #38bdf8",
        highlightStyle: "marker",
        highlightHeight: 72,
        highlightPadding: 6,
        highlightRadius: 6,
        highlightTextColor: "#0f172a",
        highlightDrawSpeed: 0.6,
        highlightSequence: "sequential",
        textRevealAnim: "slideUp",
        ...commonTransformDefaults,
        widthPct: 80,
        heightPct: 60,
        ...commonAppearanceDefaults,
        accentColor: "#fde047",
        bgColor: "#0f172a",
        bgOpacity: 0.86,
        borderColor: "#475569",
        borderWidth: 1,
        cornerRadius: 18,
        backdropBlur: 12,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "700",
        fontSize: 38,
        lineHeight: 1.48,
        letterSpacing: -0.3,
        textAlign: "left",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontSize: 20,
        authorColor: "#f8fafc",
        sourceFontSize: 14,
        sourceColor: "#94a3b8",
        ...commonAnimationDefaults,
        totalDuration: 5,
        entranceDuration: 0.7,
        holdDuration: 3.7,
        exitDuration: 0.6,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Floating Quote Card (6s / 180f) ───────────────────────────
    {
      id: "quote-floating-card",
      name: "Floating Quote Card",
      category: "Quote Animation",
      description: "Modern glassmorphic quote card with optional avatar, customizable gradient/border/blur, and staggered content entrance.",
      schemaVersion: 2,
      defaultDurationInFrames: 180,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [{ key: "avatarMedia", label: "Author Avatar", accept: "image" }],
      previewConfig: { posterFrameRatio: 0.52, durationSeconds: 6, backgroundStyle: "media" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        {
          key: "avatarMedia",
          label: "Author Avatar Image",
          section: "content",
          type: "media",
          mediaAccept: "image"
        },
        {
          key: "avatarSize",
          label: "Avatar Size",
          section: "appearance",
          type: "slider",
          min: 32,
          max: 112,
          step: 2,
          unit: "px"
        },
        {
          key: "avatarShape",
          label: "Avatar Shape",
          section: "appearance",
          type: "select",
          options: [
            { label: "Circle", value: "circle" },
            { label: "Rounded Square", value: "rounded" },
            { label: "Square", value: "square" }
          ]
        },
        {
          key: "authorLayout",
          label: "Author & Source Layout",
          section: "transform",
          type: "select",
          options: [
            { label: "Inline Row", value: "inline" },
            { label: "Stacked", value: "stacked" },
            { label: "Centered", value: "centered" }
          ]
        },
        {
          key: "cardPadding",
          label: "Card Padding",
          section: "transform",
          type: "slider",
          min: 16,
          max: 72,
          step: 2,
          unit: "px"
        },
        {
          key: "useGradientBg",
          label: "Use Gradient Background",
          section: "appearance",
          type: "boolean"
        },
        {
          key: "entranceScale",
          label: "Entrance Start Scale",
          section: "animation",
          type: "slider",
          min: 0.75,
          max: 1.05,
          step: 0.01,
          unit: "\xD7"
        },
        {
          key: "entranceMoveY",
          label: "Entrance Vertical Offset",
          section: "animation",
          type: "slider",
          min: 0,
          max: 120,
          step: 4,
          unit: "px"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "When typography, motion, and pacing work together, every frame feels effortless.",
        author: "Daniel Park",
        authorRole: "Lead Motion Designer",
        textDirection: "auto",
        avatarMedia: "",
        avatarSize: 52,
        avatarShape: "circle",
        authorLayout: "inline",
        cardPadding: 38,
        useGradientBg: true,
        entranceScale: 0.92,
        entranceMoveY: 36,
        ...commonTransformDefaults,
        widthPct: 72,
        heightPct: 62,
        ...commonAppearanceDefaults,
        accentColor: "#818cf8",
        gradient: "linear-gradient(145deg, rgba(30,27,75,0.92) 0%, rgba(15,23,42,0.94) 100%)",
        bgColor: "#0f172a",
        bgOpacity: 0.9,
        borderColor: "#c7d2fe",
        borderWidth: 1,
        cornerRadius: 24,
        shadowStrength: 0.7,
        backdropBlur: 18,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "600",
        fontSize: 32,
        lineHeight: 1.4,
        letterSpacing: -0.2,
        textAlign: "left",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontSize: 19,
        authorColor: "#ffffff",
        sourceFontSize: 14,
        sourceColor: "#a5b4fc",
        ...commonAnimationDefaults,
        totalDuration: 6,
        entranceDuration: 0.85,
        holdDuration: 4.45,
        exitDuration: 0.7,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Cinematic Quote (7s / 210f) ───────────────────────────────
    {
      id: "quote-cinematic",
      name: "Cinematic Quote",
      category: "Quote Animation",
      description: "Full-frame cinematic quote with atmospheric dimming, optional blur/vignette, tracked fade-in, and horizontal author rule.",
      schemaVersion: 2,
      defaultDurationInFrames: 210,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [{ key: "bgMedia", label: "Background Media (Image / Video)", accept: "any" }],
      previewConfig: { posterFrameRatio: 0.55, durationSeconds: 7, backgroundStyle: "media" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        {
          key: "bgMedia",
          label: "Optional Background Media",
          section: "content",
          type: "media",
          mediaAccept: "any"
        },
        {
          key: "bgDimOpacity",
          label: "Background Dimming",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 0.96,
          step: 0.02
        },
        {
          key: "bgBlur",
          label: "Background Blur",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 28,
          step: 1,
          unit: "px"
        },
        { key: "showVignette", label: "Cinematic Vignette", section: "appearance", type: "boolean" },
        {
          key: "vignetteIntensity",
          label: "Vignette Strength",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 1,
          step: 0.05,
          showWhen: { key: "showVignette", equals: true }
        },
        {
          key: "showAuthorRule",
          label: "Author Separator Line",
          section: "appearance",
          type: "boolean"
        },
        {
          key: "authorRuleWidth",
          label: "Separator Line Width",
          section: "appearance",
          type: "slider",
          min: 24,
          max: 260,
          step: 4,
          unit: "px",
          showWhen: { key: "showAuthorRule", equals: true }
        },
        {
          key: "authorRuleColor",
          label: "Separator Line Color",
          section: "appearance",
          type: "color",
          showWhen: { key: "showAuthorRule", equals: true }
        },
        {
          key: "fadeDuration",
          label: "Fade-In Duration",
          section: "animation",
          type: "slider",
          min: 0.3,
          max: 3,
          step: 0.1,
          unit: "s"
        },
        {
          key: "moveDistance",
          label: "Vertical Drift Distance",
          section: "animation",
          type: "slider",
          min: 0,
          max: 80,
          step: 2,
          unit: "px"
        },
        {
          key: "letterSpacingAnimStart",
          label: "Start Letter Spacing (LTR)",
          section: "animation",
          type: "slider",
          min: -2,
          max: 14,
          step: 0.5,
          unit: "px"
        },
        {
          key: "letterSpacingAnimEnd",
          label: "End Letter Spacing (LTR)",
          section: "animation",
          type: "slider",
          min: -2,
          max: 10,
          step: 0.5,
          unit: "px"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "Cinema is a mosaic made of time.",
        author: "Andrei Tarkovsky",
        authorRole: "Sculpting in Time",
        textDirection: "auto",
        bgMedia: "",
        bgDimOpacity: 0.62,
        bgBlur: 4,
        showVignette: true,
        vignetteIntensity: 0.72,
        showAuthorRule: true,
        authorRuleWidth: 96,
        authorRuleColor: "#e2e8f0",
        fadeDuration: 1.35,
        moveDistance: 28,
        letterSpacingAnimStart: 4,
        letterSpacingAnimEnd: 0.5,
        ...commonTransformDefaults,
        widthPct: 80,
        heightPct: 70,
        ...commonAppearanceDefaults,
        accentColor: "#e2e8f0",
        bgColor: "#05070d",
        bgOpacity: 0.62,
        borderWidth: 0,
        cornerRadius: 0,
        shadowStrength: 0.4,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Playfair Display", Georgia, "Noto Naskh Arabic", serif',
        fontWeight: "400",
        fontSize: 44,
        lineHeight: 1.36,
        letterSpacing: 0.5,
        textAlign: "center",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontFamily: 'Inter, "Vazirmatn", sans-serif',
        authorFontWeight: "600",
        authorFontSize: 18,
        authorColor: "#e2e8f0",
        authorLetterSpacing: 2.2,
        sourceFontSize: 13,
        sourceColor: "#94a3b8",
        sourceLetterSpacing: 1.2,
        ...commonAnimationDefaults,
        totalDuration: 7,
        entranceDuration: 1.5,
        holdDuration: 4.4,
        exitDuration: 1.1,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Animated Pull Quote (5s / 150f) ───────────────────────────
    {
      id: "quote-pull-accent",
      name: "Animated Pull Quote",
      category: "Quote Animation",
      description: "Magazine-style pull quote with vertical accent bar drawing top-to-bottom followed by horizontal masked text reveals.",
      schemaVersion: 2,
      defaultDurationInFrames: 150,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.55, durationSeconds: 5, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildMultilingualContentFields(),
        {
          key: "linePosition",
          label: "Accent Line Position",
          section: "appearance",
          type: "select",
          options: [
            { label: "Auto (Start Side)", value: "auto" },
            { label: "Left Side", value: "left" },
            { label: "Right Side", value: "right" }
          ]
        },
        {
          key: "lineWidth",
          label: "Accent Line Width",
          section: "appearance",
          type: "slider",
          min: 2,
          max: 18,
          step: 1,
          unit: "px"
        },
        {
          key: "lineHeightPct",
          label: "Accent Line Height",
          section: "appearance",
          type: "slider",
          min: 30,
          max: 100,
          step: 5,
          unit: "%"
        },
        { key: "lineColor", label: "Accent Line Color", section: "appearance", type: "color" },
        { key: "showBgPanel", label: "Show Background Panel", section: "appearance", type: "boolean" },
        {
          key: "blockPadding",
          label: "Quote Block Padding",
          section: "transform",
          type: "slider",
          min: 8,
          max: 64,
          step: 2,
          unit: "px"
        },
        {
          key: "authorPlacement",
          label: "Author Placement",
          section: "transform",
          type: "select",
          options: [
            { label: "Below Quote", value: "below" },
            { label: "Above Quote", value: "above" }
          ]
        },
        {
          key: "revealDirection",
          label: "Mask Reveal Direction",
          section: "animation",
          type: "select",
          options: [
            { label: "Auto (From Line)", value: "auto" },
            { label: "From Left", value: "left" },
            { label: "From Right", value: "right" },
            { label: "From Bottom", value: "up" }
          ]
        },
        {
          key: "revealStagger",
          label: "Reveal Stagger",
          section: "animation",
          type: "slider",
          min: 0.04,
          max: 0.6,
          step: 0.02,
          unit: "s"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildQuoteExtraTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        quoteText: "Simplicity is about subtracting the obvious\nand adding the meaningful.",
        author: "John Maeda",
        authorRole: "The Laws of Simplicity",
        textDirection: "auto",
        linePosition: "auto",
        lineWidth: 6,
        lineHeightPct: 100,
        lineColor: "#38bdf8",
        showBgPanel: true,
        blockPadding: 28,
        authorPlacement: "below",
        revealDirection: "auto",
        revealStagger: 0.18,
        ...commonTransformDefaults,
        widthPct: 78,
        heightPct: 54,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgColor: "#0f172a",
        bgOpacity: 0.72,
        borderColor: "#38bdf8",
        borderWidth: 0,
        cornerRadius: 12,
        backdropBlur: 10,
        shadowStrength: 0.35,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "700",
        fontSize: 38,
        lineHeight: 1.28,
        letterSpacing: -0.4,
        textAlign: "left",
        textColor: "#f8fafc",
        ...COMMON_QUOTE_EXTRA_TYPOGRAPHY_DEFAULTS,
        authorFontSize: 19,
        authorColor: "#7dd3fc",
        sourceFontSize: 13,
        sourceColor: "#cbd5e1",
        ...commonAnimationDefaults,
        totalDuration: 5,
        entranceDuration: 0.9,
        holdDuration: 3.45,
        exitDuration: 0.65,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
}

// src/presets/kineticDefinitions.ts
var TEXT_DIRECTION_OPTIONS2 = [
  { label: "Auto (Detect Persian / Arabic)", value: "auto" },
  { label: "Left to Right (LTR)", value: "ltr" },
  { label: "Right to Left (RTL)", value: "rtl" }
];
var ORDER_OPTIONS = [
  { label: "Sequential", value: "sequential" },
  { label: "Reverse", value: "reverse" },
  { label: "Center Out", value: "center-out" },
  { label: "Deterministic Random", value: "random" }
];
var TIMING_MODE_OPTIONS = [
  { label: "Fixed Stagger", value: "stagger" },
  { label: "Auto Evenly Distributed", value: "auto" },
  { label: "Manual Per-Word Timing", value: "manual" }
];
var EASE_OPTIONS = [
  { label: "Linear", value: "linear" },
  { label: "Ease Out", value: "easeOut" },
  { label: "Ease Out Cubic", value: "easeOutCubic" },
  { label: "Ease In Out Cubic", value: "easeInOutCubic" },
  { label: "Overshoot", value: "overshoot" },
  { label: "Spring", value: "spring" },
  { label: "Bounce", value: "bounce" }
];
var DIR_4_OPTIONS = [
  { label: "Up", value: "up" },
  { label: "Down", value: "down" },
  { label: "Left", value: "left" },
  { label: "Right", value: "right" }
];
function createKineticPresets(shared) {
  const {
    buildTransformFields: buildTransformFields2,
    commonTransformDefaults,
    buildAppearanceFields: buildAppearanceFields2,
    commonAppearanceDefaults,
    buildTypographyFields: buildTypographyFields2,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  const dirField = {
    key: "textDirection",
    label: "Text Direction",
    section: "content",
    type: "select",
    options: TEXT_DIRECTION_OPTIONS2
  };
  const timingModeField = {
    key: "timingMode",
    label: "Timing Mode",
    section: "animation",
    type: "select",
    options: TIMING_MODE_OPTIONS
  };
  const rawPresets = [
    // ── Preset 01 — Word Pop (3s / 90f) ───────────────────────────────────────
    {
      id: "kinetic-word-pop",
      name: "Word Pop",
      category: "Kinetic Typography",
      description: "Individual word pop scaling from start scale through overshoot to 100% with configurable stagger, order, and per-word colors.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.56, durationSeconds: 3, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "headline", label: "Text Content", section: "content", type: "textarea" },
        { key: "kicker", label: "Optional Top Kicker", section: "content", type: "text" },
        dirField,
        { key: "wordSpacing", label: "Word Spacing", section: "typography", type: "slider", min: 2, max: 36, step: 1, unit: "px" },
        {
          key: "perWordColors",
          label: "Per-Word Colors",
          section: "appearance",
          type: "text",
          placeholder: "#ffffff, #a78bfa, #38bdf8",
          description: "Comma-separated hex colors cycled across words."
        },
        timingModeField,
        { key: "wordStagger", label: "Word Stagger", section: "animation", type: "slider", min: 0.02, max: 0.5, step: 0.02, unit: "s" },
        { key: "startScale", label: "Starting Scale", section: "animation", type: "slider", min: 0.4, max: 1, step: 0.02, unit: "\xD7" },
        { key: "overshootScale", label: "Overshoot Scale", section: "animation", type: "slider", min: 1, max: 1.35, step: 0.01, unit: "\xD7" },
        { key: "bounceIntensity", label: "Bounce Intensity", section: "animation", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "verticalOffset", label: "Vertical Offset", section: "animation", type: "slider", min: 0, max: 90, step: 2, unit: "px" },
        { key: "revealOrder", label: "Reveal Order", section: "animation", type: "select", options: ORDER_OPTIONS },
        {
          key: "randomSeed",
          label: "Random Seed",
          section: "animation",
          type: "number",
          min: 1,
          max: 9999,
          step: 1,
          showWhen: { key: "revealOrder", equals: "random" }
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        headline: "MAKE EVERY FRAME COUNT",
        kicker: "",
        textDirection: "auto",
        wordSpacing: 14,
        perWordColors: "#ffffff, #ffffff, #c4b5fd, #38bdf8",
        timingMode: "stagger",
        wordStagger: 0.12,
        startScale: 0.8,
        overshootScale: 1.06,
        bounceIntensity: 0.55,
        verticalOffset: 24,
        revealOrder: "sequential",
        randomSeed: 42,
        ...commonTransformDefaults,
        widthPct: 88,
        heightPct: 54,
        ...commonAppearanceDefaults,
        accentColor: "#a78bfa",
        bgOpacity: 0,
        borderWidth: 0,
        shadowStrength: 0.65,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 60,
        lineHeight: 1.16,
        letterSpacing: -0.8,
        textAlign: "center",
        textTransform: "uppercase",
        textColor: "#ffffff",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.55,
        holdDuration: 1.95,
        exitDuration: 0.5,
        easing: "overshoot"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Letter Cascade (3s / 90f) ─────────────────────────────────
    {
      id: "kinetic-letter-cascade",
      name: "Letter Cascade",
      category: "Kinetic Typography",
      description: "Sequential character cascade with translation, opacity, and rotation \u2014 automatically falls back to word-level for Persian/Arabic shaping safety.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.58, durationSeconds: 3, backgroundStyle: "dark" },
      parameterSchema: [
        {
          key: "text",
          label: "Text Content",
          section: "content",
          type: "textarea",
          description: "Persian & Arabic automatically use word-level cascade to preserve glyph joining."
        },
        dirField,
        { key: "charStagger", label: "Character Stagger", section: "animation", type: "slider", min: 0.01, max: 0.16, step: 5e-3, unit: "s" },
        { key: "charDuration", label: "Character Anim Duration", section: "animation", type: "slider", min: 0.15, max: 1.2, step: 0.05, unit: "s" },
        { key: "cascadeDirection", label: "Animation Direction", section: "animation", type: "select", options: DIR_4_OPTIONS },
        { key: "travelDistance", label: "Travel Distance", section: "animation", type: "slider", min: 8, max: 140, step: 4, unit: "px" },
        { key: "startRotation", label: "Starting Rotation", section: "animation", type: "slider", min: -60, max: 60, step: 2, unit: "\xB0" },
        { key: "startOpacity", label: "Starting Opacity", section: "animation", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "revealOrder", label: "Order Mode", section: "animation", type: "select", options: ORDER_OPTIONS },
        {
          key: "randomSeed",
          label: "Random Seed",
          section: "animation",
          type: "number",
          min: 1,
          max: 9999,
          step: 1,
          showWhen: { key: "revealOrder", equals: "random" }
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        text: "TYPE IN MOTION",
        textDirection: "auto",
        charStagger: 0.035,
        charDuration: 0.45,
        cascadeDirection: "up",
        travelDistance: 44,
        startRotation: -12,
        startOpacity: 0,
        revealOrder: "sequential",
        randomSeed: 7,
        ...commonTransformDefaults,
        widthPct: 88,
        heightPct: 50,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgOpacity: 0,
        borderWidth: 0,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Space Grotesk", "Vazirmatn", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 64,
        lineHeight: 1.2,
        letterSpacing: 1,
        textAlign: "center",
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.5,
        holdDuration: 2,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Mask Reveal (3s / 90f) ────────────────────────────────────
    {
      id: "kinetic-mask-reveal",
      name: "Mask Reveal",
      category: "Kinetic Typography",
      description: "Editorial clipping mask reveal supporting line, word, or block animations with descender-safe padding and optional blur.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.55, durationSeconds: 3, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "text", label: "Text Content", section: "content", type: "textarea" },
        dirField,
        {
          key: "revealUnit",
          label: "Reveal By",
          section: "animation",
          type: "select",
          options: [
            { label: "Line", value: "line" },
            { label: "Word", value: "word" },
            { label: "Entire Block", value: "block" }
          ]
        },
        { key: "revealDirection", label: "Reveal Direction", section: "animation", type: "select", options: DIR_4_OPTIONS },
        { key: "travelDistance", label: "Travel Distance", section: "animation", type: "slider", min: 20, max: 140, step: 4, unit: "%" },
        { key: "maskPadding", label: "Mask Padding (px)", section: "appearance", type: "slider", min: 2, max: 28, step: 1, unit: "px" },
        { key: "lineStagger", label: "Line / Word Stagger", section: "animation", type: "slider", min: 0.04, max: 0.5, step: 0.02, unit: "s" },
        { key: "optionalBlur", label: "Optional Blur", section: "appearance", type: "slider", min: 0, max: 18, step: 1, unit: "px" },
        { key: "opacityAnim", label: "Fade Opacity", section: "animation", type: "boolean" },
        { key: "entranceEasing", label: "Entrance Easing", section: "animation", type: "select", options: EASE_OPTIONS },
        { key: "exitEasing", label: "Exit Easing", section: "animation", type: "select", options: EASE_OPTIONS },
        timingModeField,
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        text: "DESIGN WITH\nMOTION &\nPRECISION",
        textDirection: "auto",
        revealUnit: "line",
        revealDirection: "up",
        travelDistance: 105,
        maskPadding: 8,
        lineStagger: 0.14,
        optionalBlur: 0,
        opacityAnim: true,
        entranceEasing: "easeOutCubic",
        exitEasing: "easeInOutCubic",
        timingMode: "stagger",
        ...commonTransformDefaults,
        widthPct: 82,
        heightPct: 62,
        ...commonAppearanceDefaults,
        accentColor: "#818cf8",
        bgOpacity: 0,
        borderWidth: 0,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 58,
        lineHeight: 1.12,
        letterSpacing: -0.8,
        textAlign: "left",
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.65,
        holdDuration: 1.85,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Stacked Words (4s / 120f) ─────────────────────────────────
    {
      id: "kinetic-stacked-words",
      name: "Stacked Words",
      category: "Kinetic Typography",
      description: "Bold poster-like stacked rows sliding in from alternating directions with per-row sizes, colors, and outline options.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.58, durationSeconds: 4, backgroundStyle: "dark" },
      parameterSchema: [
        {
          key: "rowsText",
          label: "Editable Rows (1 per line)",
          section: "content",
          type: "textarea"
        },
        dirField,
        {
          key: "rowFontSizes",
          label: "Row Font Sizes (px CSV)",
          section: "typography",
          type: "text",
          placeholder: "56, 86, 52, 74"
        },
        {
          key: "rowColors",
          label: "Row Colors (hex CSV)",
          section: "appearance",
          type: "text",
          placeholder: "#f8fafc, #a78bfa, #38bdf8, #f8fafc"
        },
        { key: "rowSpacing", label: "Row Spacing", section: "typography", type: "slider", min: 0, max: 32, step: 1, unit: "px" },
        {
          key: "alternatingDir",
          label: "Movement Direction",
          section: "animation",
          type: "select",
          options: [
            { label: "Alternating Left / Right", value: "horizontal" },
            { label: "Alternating Up / Down", value: "vertical" },
            { label: "All From Left", value: "left" },
            { label: "All From Right", value: "right" }
          ]
        },
        { key: "rowStagger", label: "Row Stagger", section: "animation", type: "slider", min: 0.04, max: 0.5, step: 0.02, unit: "s" },
        {
          key: "outlineStyle",
          label: "Outline Styling",
          section: "appearance",
          type: "select",
          options: [
            { label: "None (Solid Fill)", value: "none" },
            { label: "Alternate Rows Outlined", value: "alternate" },
            { label: "All Rows Outlined", value: "all" }
          ]
        },
        { key: "outlineWidth", label: "Outline Width", section: "appearance", type: "slider", min: 1, max: 6, step: 0.5, unit: "px" },
        { key: "autoFitWidth", label: "Auto-Fit Width", section: "transform", type: "boolean" },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        rowsText: "CREATE\nBOLD\nVISUAL\nSTORIES",
        textDirection: "auto",
        rowFontSizes: "52, 84, 52, 72",
        rowColors: "#f8fafc, #c4b5fd, #38bdf8, #f8fafc",
        rowSpacing: 6,
        alternatingDir: "horizontal",
        rowStagger: 0.14,
        outlineStyle: "alternate",
        outlineWidth: 2,
        autoFitWidth: true,
        ...commonTransformDefaults,
        widthPct: 86,
        heightPct: 76,
        ...commonAppearanceDefaults,
        accentColor: "#c4b5fd",
        bgOpacity: 0,
        borderWidth: 0,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: 'Impact, "Plus Jakarta Sans", "Vazirmatn", sans-serif',
        fontWeight: "900",
        fontSize: 64,
        lineHeight: 1,
        letterSpacing: 1,
        textAlign: "center",
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.65,
        holdDuration: 2.75,
        exitDuration: 0.6,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Word Roller (5s / 150f) ───────────────────────────────────
    {
      id: "kinetic-word-roller",
      name: "Word Roller",
      category: "Kinetic Typography",
      description: "Masked text carousel rolling one word at a time vertically or horizontally with optional 3D tilt and motion blur.",
      schemaVersion: 2,
      defaultDurationInFrames: 150,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.45, durationSeconds: 5, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "prefixText", label: "Optional Static Prefix", section: "content", type: "text" },
        {
          key: "wordsList",
          label: "Words List (comma or line)",
          section: "content",
          type: "textarea"
        },
        dirField,
        { key: "wordHoldDuration", label: "Word Hold Duration", section: "animation", type: "slider", min: 0.3, max: 2.5, step: 0.05, unit: "s" },
        { key: "transitionDuration", label: "Transition Duration", section: "animation", type: "slider", min: 0.15, max: 1, step: 0.05, unit: "s" },
        { key: "rollDirection", label: "Roll Direction", section: "animation", type: "select", options: DIR_4_OPTIONS },
        { key: "viewportWidthPct", label: "Viewport Width", section: "transform", type: "slider", min: 25, max: 98, step: 1, unit: "%" },
        { key: "viewportHeightPx", label: "Viewport Height", section: "transform", type: "slider", min: 52, max: 180, step: 4, unit: "px" },
        { key: "enable3D", label: "3D Rotate Transition", section: "animation", type: "boolean" },
        { key: "blurIntensity", label: "Motion Blur", section: "appearance", type: "slider", min: 0, max: 16, step: 1, unit: "px" },
        { key: "loopCount", label: "Loop Count (0 = \u221E)", section: "animation", type: "slider", min: 0, max: 6, step: 1 },
        { key: "holdFinalWord", label: "Hold Final Word", section: "animation", type: "boolean" },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        prefixText: "BUILT FOR",
        wordsList: "CREATORS, EDITORS, DESIGNERS, STORYTELLERS",
        textDirection: "auto",
        wordHoldDuration: 0.85,
        transitionDuration: 0.38,
        rollDirection: "up",
        viewportWidthPct: 86,
        viewportHeightPx: 92,
        enable3D: true,
        blurIntensity: 6,
        loopCount: 0,
        holdFinalWord: false,
        ...commonTransformDefaults,
        widthPct: 90,
        heightPct: 48,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgColor: "#0f172a",
        bgOpacity: 0.55,
        borderColor: "#38bdf8",
        borderWidth: 1,
        cornerRadius: 16,
        backdropBlur: 10,
        ...commonTypographyDefaults,
        fontFamily: '"Space Grotesk", "Vazirmatn", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 52,
        lineHeight: 1.15,
        letterSpacing: -0.5,
        textAlign: "center",
        textColor: "#38bdf8",
        ...commonAnimationDefaults,
        totalDuration: 5,
        entranceDuration: 0.4,
        holdDuration: 4.1,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Animated Number Counter (3s / 90f) ────────────────────────
    {
      id: "kinetic-number-counter",
      name: "Animated Number Counter",
      category: "Kinetic Typography",
      description: "Tabular-numeral animated counter with locale/currency/percentage formatting, labels, and optional progress bar.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.72, durationSeconds: 3, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "supportLabel", label: "Supporting Label", section: "content", type: "text" },
        { key: "startValue", label: "Start Value", section: "content", type: "number", step: 1 },
        { key: "endValue", label: "End Value", section: "content", type: "number", step: 1 },
        { key: "prefix", label: "Prefix", section: "content", type: "text" },
        { key: "suffix", label: "Suffix", section: "content", type: "text" },
        {
          key: "formatMode",
          label: "Number Format",
          section: "content",
          type: "select",
          options: [
            { label: "Standard Number", value: "number" },
            { label: "Currency", value: "currency" },
            { label: "Percentage (%)", value: "percent" }
          ]
        },
        {
          key: "currencyCode",
          label: "Currency Code",
          section: "content",
          type: "text",
          showWhen: { key: "formatMode", equals: "currency" }
        },
        {
          key: "numberLocale",
          label: "Locale",
          section: "content",
          type: "select",
          options: [
            { label: "English (en-US)", value: "en-US" },
            { label: "Persian (fa-IR)", value: "fa-IR" },
            { label: "Arabic (ar-SA)", value: "ar-SA" },
            { label: "German (de-DE)", value: "de-DE" },
            { label: "French (fr-FR)", value: "fr-FR" }
          ]
        },
        { key: "decimalPlaces", label: "Decimal Places", section: "content", type: "slider", min: 0, max: 4, step: 1 },
        { key: "useThousands", label: "Thousands Separators", section: "content", type: "boolean" },
        { key: "showProgressBar", label: "Show Progress Bar", section: "appearance", type: "boolean" },
        {
          key: "progressBarColor",
          label: "Progress Bar Color",
          section: "appearance",
          type: "color",
          showWhen: { key: "showProgressBar", equals: true }
        },
        { key: "countEasing", label: "Count Easing", section: "animation", type: "select", options: EASE_OPTIONS },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        supportLabel: "MONTHLY ACTIVE CREATORS",
        startValue: 0,
        endValue: 12450,
        prefix: "",
        suffix: "+",
        formatMode: "number",
        currencyCode: "USD",
        numberLocale: "en-US",
        decimalPlaces: 0,
        useThousands: true,
        showProgressBar: true,
        progressBarColor: "#38bdf8",
        countEasing: "easeOutCubic",
        ...commonTransformDefaults,
        widthPct: 72,
        heightPct: 48,
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        bgColor: "#0f172a",
        bgOpacity: 0.72,
        borderColor: "#38bdf8",
        borderWidth: 1,
        cornerRadius: 18,
        backdropBlur: 12,
        ...commonTypographyDefaults,
        fontFamily: '"Space Grotesk", "Vazirmatn", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 82,
        lineHeight: 1.05,
        letterSpacing: -1.5,
        textAlign: "center",
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 2,
        holdDuration: 0.6,
        exitDuration: 0.4,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 07 — Outline to Fill (3s / 90f) ────────────────────────────────
    {
      id: "kinetic-outline-fill",
      name: "Outline to Fill",
      category: "Kinetic Typography",
      description: "Outlined display typography that progressively fills with solid color or gradient using directional clipping masks.",
      schemaVersion: 2,
      defaultDurationInFrames: 90,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.62, durationSeconds: 3, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "headline", label: "Text Content", section: "content", type: "textarea" },
        dirField,
        { key: "outlineColor", label: "Outline Color", section: "appearance", type: "color" },
        { key: "outlineWidth", label: "Outline Thickness", section: "appearance", type: "slider", min: 1, max: 6, step: 0.5, unit: "px" },
        { key: "fillColor", label: "Fill Color", section: "appearance", type: "color" },
        { key: "useGradientFill", label: "Use Gradient Fill", section: "appearance", type: "boolean" },
        { key: "alternatingWords", label: "Alternate Outlined / Filled", section: "appearance", type: "boolean" },
        { key: "fillDirection", label: "Fill Direction", section: "animation", type: "select", options: DIR_4_OPTIONS },
        { key: "fillDuration", label: "Fill Duration", section: "animation", type: "slider", min: 0.25, max: 2.5, step: 0.05, unit: "s" },
        { key: "wordStagger", label: "Word Stagger", section: "animation", type: "slider", min: 0, max: 0.5, step: 0.02, unit: "s" },
        { key: "enableScaleAnim", label: "Subtle Scale Pop", section: "animation", type: "boolean" },
        timingModeField,
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        headline: "BOLD VISUAL IMPACT",
        textDirection: "auto",
        outlineColor: "#c4b5fd",
        outlineWidth: 2,
        fillColor: "#f8fafc",
        useGradientFill: true,
        alternatingWords: false,
        fillDirection: "left",
        fillDuration: 0.85,
        wordStagger: 0.16,
        enableScaleAnim: true,
        timingMode: "stagger",
        ...commonTransformDefaults,
        widthPct: 90,
        heightPct: 50,
        ...commonAppearanceDefaults,
        accentColor: "#a78bfa",
        gradient: "linear-gradient(90deg, #c4b5fd 0%, #38bdf8 100%)",
        bgOpacity: 0,
        borderWidth: 0,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: 'Impact, "Plus Jakarta Sans", "Vazirmatn", sans-serif',
        fontWeight: "900",
        fontSize: 66,
        lineHeight: 1.15,
        letterSpacing: 1,
        textAlign: "center",
        textTransform: "uppercase",
        textColor: "#ffffff",
        ...commonAnimationDefaults,
        totalDuration: 3,
        entranceDuration: 0.9,
        holdDuration: 1.6,
        exitDuration: 0.5,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 08 — Dynamic Word Emphasis (4s / 120f) ─────────────────────────
    {
      id: "kinetic-word-emphasis",
      name: "Dynamic Word Emphasis",
      category: "Kinetic Typography",
      description: "Emphasizes selected words with scale, color, underline draw, or highlight stroke without shifting surrounding layout.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: { kind: "overlay", allowedTrackTypes: ["motion"] },
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.6, durationSeconds: 4, backgroundStyle: "dark" },
      parameterSchema: [
        { key: "text", label: "Editable Sentence", section: "content", type: "textarea" },
        {
          key: "emphasisWords",
          label: "Emphasized Words (CSV)",
          section: "content",
          type: "text",
          placeholder: "unforgettable, stories",
          description: "Words or 1-based positions (e.g. 2, 5) to emphasize."
        },
        dirField,
        {
          key: "emphasisStyle",
          label: "Emphasis Style",
          section: "appearance",
          type: "select",
          options: [
            { label: "Scale + Color", value: "combo" },
            { label: "Scale Only", value: "scale" },
            { label: "Color Change", value: "color" },
            { label: "Underline Draw", value: "underline" },
            { label: "Background Highlight", value: "highlight" },
            { label: "Bold Weight Boost", value: "weight" }
          ]
        },
        { key: "emphasisColor", label: "Emphasis Color", section: "appearance", type: "color" },
        { key: "emphasisScale", label: "Scale Amount", section: "transform", type: "slider", min: 1, max: 1.45, step: 0.02, unit: "\xD7" },
        { key: "underlineThickness", label: "Underline Thickness", section: "appearance", type: "slider", min: 2, max: 10, step: 1, unit: "px" },
        { key: "highlightPadding", label: "Highlight Padding", section: "appearance", type: "slider", min: 0, max: 14, step: 1, unit: "px" },
        { key: "emphasisDuration", label: "Emphasis Duration", section: "animation", type: "slider", min: 0.2, max: 1.5, step: 0.05, unit: "s" },
        { key: "emphasisOrder", label: "Emphasis Order", section: "animation", type: "select", options: ORDER_OPTIONS },
        timingModeField,
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        text: "Turn ordinary footage into unforgettable stories.",
        emphasisWords: "ordinary, unforgettable",
        textDirection: "auto",
        emphasisStyle: "combo",
        emphasisColor: "#fbbf24",
        emphasisScale: 1.14,
        underlineThickness: 4,
        highlightPadding: 6,
        emphasisDuration: 0.55,
        emphasisOrder: "sequential",
        timingMode: "stagger",
        ...commonTransformDefaults,
        widthPct: 84,
        heightPct: 52,
        ...commonAppearanceDefaults,
        accentColor: "#fbbf24",
        bgColor: "#0f172a",
        bgOpacity: 0.45,
        borderWidth: 0,
        cornerRadius: 16,
        backdropBlur: 8,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif',
        fontWeight: "600",
        fontSize: 44,
        lineHeight: 1.42,
        letterSpacing: -0.3,
        textAlign: "center",
        textColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.5,
        holdDuration: 2.95,
        exitDuration: 0.55,
        stagger: 0.45,
        easing: "overshoot"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
  const dedupeFields2 = (fields) => {
    const seen = /* @__PURE__ */ new Set();
    return fields.filter((field) => {
      if (seen.has(field.key)) return false;
      seen.add(field.key);
      return true;
    });
  };
  return rawPresets.map((preset) => ({
    ...preset,
    parameterSchema: dedupeFields2(preset.parameterSchema)
  }));
}

// src/presets/transitionDefinitions.ts
var EASE_OPTIONS2 = [
  { label: "Linear", value: "linear" },
  { label: "Ease In Out", value: "easeInOut" },
  { label: "Ease Out Cubic", value: "easeOutCubic" },
  { label: "Ease In Out Cubic", value: "easeInOutCubic" },
  { label: "Overshoot", value: "overshoot" },
  { label: "Spring", value: "spring" },
  { label: "Bounce", value: "bounce" }
];
var DIR_4_OPTIONS2 = [
  { label: "Left", value: "left" },
  { label: "Right", value: "right" },
  { label: "Up", value: "up" },
  { label: "Down", value: "down" }
];
var SHAPE_OPTIONS = [
  { label: "Circle", value: "circle" },
  { label: "Ellipse", value: "ellipse" },
  { label: "Rectangle", value: "rect" },
  { label: "Rounded Rectangle", value: "roundedRect" },
  { label: "Diamond", value: "diamond" }
];
var MORPH_SHAPE_OPTIONS = [
  { label: "Circle", value: "circle" },
  { label: "Rounded Square", value: "roundedRect" },
  { label: "Diamond", value: "diamond" },
  { label: "Square", value: "square" },
  { label: "Hexagon", value: "hexagon" },
  { label: "Star", value: "star" }
];
function createTransitionPresets(shared) {
  const {
    buildTransformFields: buildTransformFields2,
    commonTransformDefaults,
    commonAppearanceDefaults,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  const baseCompatibility = {
    kind: "transition",
    allowedTrackTypes: ["motion", "image", "video"],
    attachesToBoundary: true
  };
  const reverseField = {
    key: "reverseTransition",
    label: "Reverse Transition",
    section: "animation",
    type: "boolean"
  };
  const freezeField = {
    key: "freezeFallback",
    label: "Freeze-Frame Handle Fallback",
    section: "animation",
    type: "boolean",
    description: "Explicitly holds boundary frames when adjacent clip handles are too short."
  };
  const sharedTransformKeys = /* @__PURE__ */ new Set(["opacity"]);
  const sharedAnimKeys = /* @__PURE__ */ new Set(["totalDuration", "easing", "bezierCurve", "overshoot", "durationBehavior"]);
  const buildTransitionSharedFields = () => [
    ...buildTransformFields2().filter((f) => sharedTransformKeys.has(f.key)),
    ...buildAnimationFields2().filter((f) => sharedAnimKeys.has(f.key))
  ];
  const dedupeFields2 = (fields) => {
    const seen = /* @__PURE__ */ new Set();
    return fields.filter((field) => {
      if (seen.has(field.key)) return false;
      seen.add(field.key);
      return true;
    });
  };
  const rawPresets = [
    // ── Preset 01 — Layered Panel Wipe (0.8s / 24f) ───────────────────────────
    {
      id: "trans-layered-panels",
      name: "Layered Panel Wipe",
      category: "Custom Transitions",
      description: "Multi-layer staggered solid color panels sweeping across the cut to reveal the incoming clip.",
      schemaVersion: 2,
      defaultDurationInFrames: 24,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.48, durationSeconds: 2, isTransitionPreview: true },
      parameterSchema: [
        { key: "panelCount", label: "Panel Count", section: "content", type: "slider", min: 1, max: 5, step: 1 },
        { key: "panelColors", label: "Panel Colors (CSV)", section: "appearance", type: "text", placeholder: "#4f46e5, #0ea5e9, #f8fafc" },
        { key: "direction", label: "Direction", section: "animation", type: "select", options: DIR_4_OPTIONS2 },
        { key: "panelAngle", label: "Panel Angle", section: "transform", type: "slider", min: -35, max: 35, step: 1, unit: "\xB0" },
        { key: "panelWidthPct", label: "Panel Width", section: "transform", type: "slider", min: 40, max: 160, step: 5, unit: "%" },
        { key: "panelStagger", label: "Panel Stagger", section: "animation", type: "slider", min: 0.03, max: 0.25, step: 0.01 },
        { key: "panelGap", label: "Panel Gap", section: "appearance", type: "slider", min: 0, max: 24, step: 1, unit: "px" },
        { key: "panelRadius", label: "Corner Radius", section: "appearance", type: "slider", min: 0, max: 40, step: 2, unit: "px" },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        panelCount: 3,
        panelColors: "#1e1b4b, #6366f1, #38bdf8",
        direction: "left",
        panelAngle: 12,
        panelWidthPct: 120,
        panelStagger: 0.1,
        panelGap: 0,
        panelRadius: 0,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.8,
        entranceDuration: 0.4,
        holdDuration: 0,
        exitDuration: 0.4,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Push Slide (0.6s / 18f) ───────────────────────────────────
    {
      id: "trans-push-slide",
      name: "Push Slide",
      category: "Custom Transitions",
      description: "Seamless two-clip push or cover slide with optional parallax, motion blur, edge shadow, and overshoot.",
      schemaVersion: 2,
      defaultDurationInFrames: 18,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 1.9, isTransitionPreview: true },
      parameterSchema: [
        {
          key: "slideMode",
          label: "Slide Mode",
          section: "content",
          type: "select",
          options: [
            { label: "Push (Both Move Together)", value: "push" },
            { label: "Cover (Incoming Slides Over)", value: "cover" }
          ]
        },
        { key: "direction", label: "Direction", section: "animation", type: "select", options: DIR_4_OPTIONS2 },
        { key: "parallax", label: "Parallax Ratio", section: "animation", type: "slider", min: 0, max: 0.8, step: 0.05 },
        { key: "motionBlur", label: "Motion Blur", section: "appearance", type: "slider", min: 0, max: 20, step: 1, unit: "px" },
        { key: "edgeShadow", label: "Edge Shadow", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "overshoot", label: "Overshoot", section: "animation", type: "slider", min: 0, max: 0.6, step: 0.05 },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        slideMode: "push",
        direction: "left",
        parallax: 0.35,
        motionBlur: 6,
        edgeShadow: 0.55,
        overshoot: 0,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.6,
        entranceDuration: 0.3,
        holdDuration: 0,
        exitDuration: 0.3,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Geometric Shape Reveal (0.8s / 24f) ───────────────────────
    {
      id: "trans-shape-reveal",
      name: "Geometric Shape Reveal",
      category: "Custom Transitions",
      description: "Aspect-ratio-safe expanding or contracting circle, ellipse, rectangle, rounded rectangle, or diamond mask.",
      schemaVersion: 2,
      defaultDurationInFrames: 24,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 2, isTransitionPreview: true },
      parameterSchema: [
        { key: "maskShape", label: "Mask Shape", section: "content", type: "select", options: SHAPE_OPTIONS },
        { key: "originX", label: "Origin X", section: "transform", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "originY", label: "Origin Y", section: "transform", type: "slider", min: 0, max: 100, step: 1, unit: "%" },
        { key: "shapeRotation", label: "Rotation", section: "transform", type: "slider", min: -180, max: 180, step: 2, unit: "\xB0" },
        { key: "initialScale", label: "Initial Scale", section: "animation", type: "slider", min: 0, max: 0.8, step: 0.02 },
        { key: "finalScale", label: "Final Scale", section: "animation", type: "slider", min: 1, max: 2.2, step: 0.05 },
        { key: "edgeFeather", label: "Edge Feathering", section: "appearance", type: "slider", min: 0, max: 40, step: 1, unit: "px" },
        { key: "showBorder", label: "Show Accent Border", section: "appearance", type: "boolean" },
        { key: "borderStrokeWidth", label: "Border Width", section: "appearance", type: "slider", min: 1, max: 14, step: 1, unit: "px", showWhen: { key: "showBorder", equals: true } },
        { key: "borderStrokeColor", label: "Border Color", section: "appearance", type: "color", showWhen: { key: "showBorder", equals: true } },
        { key: "invertReveal", label: "Inverted Reveal", section: "content", type: "boolean" },
        { key: "easing", label: "Reveal Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        { key: "accentColor", label: "Border Glow Color", section: "appearance", brandKey: "accentColor", type: "color", showWhen: { key: "showBorder", equals: true } },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        maskShape: "diamond",
        originX: 50,
        originY: 50,
        shapeRotation: 0,
        initialScale: 0,
        finalScale: 1.5,
        edgeFeather: 0,
        showBorder: true,
        borderStrokeWidth: 4,
        borderStrokeColor: "#e0e7ff",
        invertReveal: false,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        accentColor: "#818cf8",
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.8,
        entranceDuration: 0.4,
        holdDuration: 0,
        exitDuration: 0.4,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Zoom Blur (0.5s / 15f) ────────────────────────────────────
    {
      id: "trans-zoom-blur",
      name: "Zoom Blur",
      category: "Custom Transitions",
      description: "Zooms outgoing clip toward a focal point with peak blur, crossfading into incoming clip settling to 1\xD7.",
      schemaVersion: 2,
      defaultDurationInFrames: 15,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 1.8, isTransitionPreview: true },
      parameterSchema: [
        {
          key: "zoomDirection",
          label: "Zoom Direction",
          section: "content",
          type: "select",
          options: [
            { label: "Zoom In", value: "in" },
            { label: "Zoom Out", value: "out" }
          ]
        },
        { key: "zoomIntensity", label: "Zoom Intensity", section: "animation", type: "slider", min: 1.1, max: 2.2, step: 0.05, unit: "\xD7" },
        { key: "incomingZoom", label: "Incoming Zoom Amount", section: "animation", type: "slider", min: 0.65, max: 1.6, step: 0.05, unit: "\xD7" },
        { key: "focalX", label: "Focal Point X", section: "transform", type: "slider", min: 10, max: 90, step: 1, unit: "%" },
        { key: "focalY", label: "Focal Point Y", section: "transform", type: "slider", min: 10, max: 90, step: 1, unit: "%" },
        { key: "blurIntensity", label: "Blur Intensity", section: "appearance", type: "slider", min: 0, max: 32, step: 1, unit: "px" },
        { key: "crossfadeMidpoint", label: "Crossfade Midpoint", section: "animation", type: "slider", min: 0.25, max: 0.75, step: 0.05 },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        zoomDirection: "in",
        zoomIntensity: 1.48,
        incomingZoom: 0.78,
        focalX: 50,
        focalY: 50,
        blurIntensity: 16,
        crossfadeMidpoint: 0.5,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.5,
        entranceDuration: 0.25,
        holdDuration: 0,
        exitDuration: 0.25,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Whip Pan (0.4s / 12f) ─────────────────────────────────────
    {
      id: "trans-whip-pan",
      name: "Whip Pan",
      category: "Custom Transitions",
      description: "Rapid camera pan whipping outgoing clip out and incoming clip in seamlessly with speed blur and slight roll.",
      schemaVersion: 2,
      defaultDurationInFrames: 12,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 1.7, isTransitionPreview: true },
      parameterSchema: [
        { key: "direction", label: "Pan Direction", section: "content", type: "select", options: DIR_4_OPTIONS2 },
        { key: "motionBlur", label: "Motion Blur Intensity", section: "appearance", type: "slider", min: 0, max: 28, step: 1, unit: "px" },
        { key: "cameraRoll", label: "Camera Rotation", section: "transform", type: "slider", min: -12, max: 12, step: 0.5, unit: "\xB0" },
        { key: "panMidpoint", label: "Transition Midpoint", section: "animation", type: "slider", min: 0.3, max: 0.7, step: 0.05 },
        { key: "easing", label: "Speed Curve", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        direction: "left",
        motionBlur: 18,
        cameraRoll: 2.5,
        panMidpoint: 0.5,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.4,
        entranceDuration: 0.2,
        holdDuration: 0,
        exitDuration: 0.2,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Paper Tear (1.0s / 30f) ───────────────────────────────────
    {
      id: "trans-paper-tear",
      name: "Paper Tear",
      category: "Custom Transitions",
      description: "Deterministic torn-paper edge reveal with paper backing strip, grain texture option, and realistic edge shadow.",
      schemaVersion: 2,
      defaultDurationInFrames: 30,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 2.2, isTransitionPreview: true },
      parameterSchema: [
        { key: "direction", label: "Tear Direction", section: "animation", type: "select", options: DIR_4_OPTIONS2 },
        { key: "edgeRoughness", label: "Edge Roughness", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "tearAmplitude", label: "Tear Amplitude", section: "appearance", type: "slider", min: 1, max: 14, step: 0.5, unit: "%" },
        { key: "edgeThickness", label: "Paper Edge Thickness", section: "appearance", type: "slider", min: 0, max: 12, step: 0.5, unit: "%" },
        { key: "paperColor", label: "Paper Color", section: "appearance", type: "color" },
        { key: "showPaperTexture", label: "Paper Grain Texture", section: "appearance", type: "boolean" },
        { key: "shadowStrength", label: "Edge Shadow Intensity", section: "appearance", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "randomSeed", label: "Random Seed", section: "content", type: "number", min: 1, max: 9999, step: 1 },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        direction: "left",
        edgeRoughness: 0.65,
        tearAmplitude: 5.5,
        edgeThickness: 3.2,
        paperColor: "#f5f0e6",
        showPaperTexture: true,
        shadowStrength: 0.65,
        randomSeed: 17,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 1,
        entranceDuration: 0.5,
        holdDuration: 0,
        exitDuration: 0.5,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 07 — Mosaic Tile Reveal (0.9s / 27f) ───────────────────────────
    {
      id: "trans-mosaic-tiles",
      name: "Mosaic Tile Reveal",
      category: "Custom Transitions",
      description: "Grid-based tile reveal with sequential, diagonal, radial, or seeded random flip/scale/fade animations.",
      schemaVersion: 2,
      defaultDurationInFrames: 27,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.52, durationSeconds: 2.1, isTransitionPreview: true },
      parameterSchema: [
        { key: "gridRows", label: "Grid Rows", section: "content", type: "slider", min: 2, max: 8, step: 1 },
        { key: "gridCols", label: "Grid Columns", section: "content", type: "slider", min: 2, max: 10, step: 1 },
        {
          key: "tileOrder",
          label: "Tile Reveal Order",
          section: "animation",
          type: "select",
          options: [
            { label: "Diagonal Wave", value: "diagonal" },
            { label: "Sequential", value: "sequential" },
            { label: "Radial Center-Out", value: "radial" },
            { label: "Seeded Random", value: "random" }
          ]
        },
        {
          key: "tileAnim",
          label: "Tile Animation Type",
          section: "animation",
          type: "select",
          options: [
            { label: "Scale Pop", value: "scale" },
            { label: "3D Flip", value: "flip" },
            { label: "Fade", value: "fade" }
          ]
        },
        { key: "tileGap", label: "Tile Gap", section: "appearance", type: "slider", min: 0, max: 8, step: 1, unit: "px" },
        { key: "tileRadius", label: "Tile Corner Radius", section: "appearance", type: "slider", min: 0, max: 20, step: 1, unit: "px" },
        { key: "randomSeed", label: "Random Seed", section: "content", type: "number", min: 1, max: 9999, step: 1, showWhen: { key: "tileOrder", equals: "random" } },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        gridRows: 4,
        gridCols: 6,
        tileOrder: "diagonal",
        tileAnim: "flip",
        tileGap: 0,
        tileRadius: 0,
        randomSeed: 29,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 0.9,
        entranceDuration: 0.45,
        holdDuration: 0,
        exitDuration: 0.45,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 08 — Shape Morph (1.0s / 30f) ──────────────────────────────────
    {
      id: "trans-shape-morph",
      name: "Shape Morph",
      category: "Custom Transitions",
      description: "Morphs a bold geometric shape across the frame, switching seamlessly to the incoming clip at full coverage.",
      schemaVersion: 2,
      defaultDurationInFrames: 30,
      compatibility: baseCompatibility,
      mediaSlots: [],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 2.2, isTransitionPreview: true },
      parameterSchema: [
        { key: "startShape", label: "Starting Shape", section: "content", type: "select", options: MORPH_SHAPE_OPTIONS },
        { key: "endShape", label: "Ending Shape", section: "content", type: "select", options: MORPH_SHAPE_OPTIONS },
        { key: "shapeColor", label: "Shape Fill Color", section: "appearance", type: "color" },
        { key: "useGradient", label: "Use Gradient Fill", section: "appearance", type: "boolean" },
        { key: "multiLayer", label: "Dual Shape Layers", section: "appearance", type: "boolean" },
        { key: "morphRotation", label: "Rotation Spin", section: "transform", type: "slider", min: -180, max: 180, step: 5, unit: "\xB0" },
        { key: "holdRatio", label: "Cover Hold Ratio", section: "animation", type: "slider", min: 0.05, max: 0.35, step: 0.05 },
        { key: "easing", label: "Easing", section: "animation", type: "select", options: EASE_OPTIONS2 },
        { key: "accentColor", label: "Accent / Layer Color", section: "appearance", brandKey: "accentColor", type: "color" },
        reverseField,
        freezeField,
        ...buildTransitionSharedFields()
      ],
      defaultValues: {
        startShape: "circle",
        endShape: "diamond",
        shapeColor: "#4f46e5",
        useGradient: true,
        multiLayer: true,
        morphRotation: 65,
        holdRatio: 0.14,
        reverseTransition: false,
        freezeFallback: true,
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        ...commonAppearanceDefaults,
        gradient: "linear-gradient(135deg, #4f46e5 0%, #38bdf8 100%)",
        accentColor: "#38bdf8",
        ...commonTypographyDefaults,
        ...commonAnimationDefaults,
        totalDuration: 1,
        entranceDuration: 0.45,
        holdDuration: 0.1,
        exitDuration: 0.45,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
  return rawPresets.map((preset) => ({
    ...preset,
    parameterSchema: dedupeFields2(preset.parameterSchema)
  }));
}

// src/presets/chapterDefinitions.ts
var PRESENTATION_MODE_OPTIONS = [
  { label: "Full-Frame Chapter Card", value: "card" },
  { label: "Transparent Overlay", value: "overlay" }
];
var TEXT_DIRECTION_OPTIONS3 = [
  { label: "Auto (Detect Persian / Arabic)", value: "auto" },
  { label: "Left to Right (LTR)", value: "ltr" },
  { label: "Right to Left (RTL)", value: "rtl" }
];
var REVEAL_DIRECTION_OPTIONS2 = [
  { label: "Slide Up", value: "up" },
  { label: "Slide Down", value: "down" },
  { label: "From Left", value: "left" },
  { label: "From Right", value: "right" }
];
function buildSharedChapterContentFields(options) {
  const fields = [
    {
      key: "presentationMode",
      label: "Presentation Mode",
      section: "content",
      type: "select",
      options: PRESENTATION_MODE_OPTIONS,
      description: "Render as a full-canvas chapter card or transparent overlay over footage."
    },
    { key: "chapterPrefix", label: "Chapter Prefix", section: "content", type: "text", placeholder: "e.g. CHAPTER, PART, SECTION" },
    { key: "chapterNumber", label: "Chapter Number", section: "content", type: "text", placeholder: "e.g. 01" },
    { key: "title", label: "Main Title", section: "content", type: "textarea" },
    { key: "subtitle", label: "Subtitle (Optional)", section: "content", type: "textarea" },
    {
      key: "textDirection",
      label: "Text Direction",
      section: "content",
      type: "select",
      options: TEXT_DIRECTION_OPTIONS3
    }
  ];
  if (!options?.hideBgMedia) {
    fields.push({
      key: "bgMedia",
      label: "Background Media (Optional)",
      section: "content",
      type: "media",
      mediaAccept: "any",
      description: "Optional image or video backdrop for card or ambient overlay mode."
    });
  }
  fields.push(
    {
      key: "logoMedia",
      label: "Logo / Badge (Optional)",
      section: "content",
      type: "media",
      mediaAccept: "image",
      description: "Optional transparent brand mark or emblem."
    },
    {
      key: "logoSize",
      label: "Logo Size",
      section: "transform",
      type: "slider",
      min: 18,
      max: 96,
      step: 2,
      unit: "px"
    },
    {
      key: "safeAreaPct",
      label: "Safe-Area Margin",
      section: "transform",
      type: "slider",
      min: 3,
      max: 16,
      step: 0.5,
      unit: "%"
    }
  );
  return fields;
}
function buildIndependentChapterTypographyFields() {
  return [
    // Prefix typography
    {
      key: "prefixFontFamily",
      label: "Prefix Font Family",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "prefixFontWeight",
      label: "Prefix Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "prefixFontSize",
      label: "Prefix Font Size",
      section: "typography",
      type: "slider",
      min: 9,
      max: 42,
      step: 1,
      unit: "px"
    },
    { key: "prefixColor", label: "Prefix Color", section: "typography", type: "color" },
    {
      key: "prefixLetterSpacing",
      label: "Prefix Letter Spacing",
      section: "typography",
      type: "slider",
      min: -2,
      max: 12,
      step: 0.25,
      unit: "px"
    },
    // Chapter Number typography
    {
      key: "numberFontFamily",
      label: "Number Font Family",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "numberFontWeight",
      label: "Number Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "numberFontSize",
      label: "Number Font Size",
      section: "typography",
      type: "slider",
      min: 10,
      max: 240,
      step: 2,
      unit: "px"
    },
    { key: "numberColor", label: "Number Color", section: "typography", type: "color" },
    // Subtitle typography
    {
      key: "subtitleFontFamily",
      label: "Subtitle Font Family",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "subtitleFontWeight",
      label: "Subtitle Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "subtitleFontSize",
      label: "Subtitle Font Size",
      section: "typography",
      type: "slider",
      min: 10,
      max: 44,
      step: 1,
      unit: "px"
    },
    { key: "subtitleColor", label: "Subtitle Color", section: "typography", type: "color" },
    {
      key: "subtitleLineHeight",
      label: "Subtitle Line Height",
      section: "typography",
      type: "slider",
      min: 1,
      max: 2,
      step: 0.05
    }
  ];
}
var SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS = {
  prefixFontFamily: "Inter, system-ui, -apple-system, sans-serif",
  prefixFontWeight: "700",
  prefixFontSize: 15,
  prefixColor: "#a490c2",
  prefixLetterSpacing: 3.2,
  numberFontFamily: '"Space Grotesk", Inter, system-ui, sans-serif',
  numberFontWeight: "800",
  numberFontSize: 18,
  numberColor: "#f8fafc",
  subtitleFontFamily: "Inter, system-ui, -apple-system, sans-serif",
  subtitleFontWeight: "400",
  subtitleFontSize: 20,
  subtitleColor: "#cbd5e1",
  subtitleLineHeight: 1.4
};
function createChapterPresets(shared) {
  const {
    buildTransformFields: buildTransformFields2,
    commonTransformDefaults,
    buildAppearanceFields: buildAppearanceFields2,
    commonAppearanceDefaults,
    buildTypographyFields: buildTypographyFields2,
    commonTypographyDefaults,
    buildAnimationFields: buildAnimationFields2,
    commonAnimationDefaults
  } = shared;
  const overlayCompatibility = {
    kind: "overlay",
    allowedTrackTypes: ["motion"]
  };
  const cardCompatibility = {
    kind: "composition",
    allowedTrackTypes: ["motion"]
  };
  const dedupeFields2 = (fields) => {
    const seen = /* @__PURE__ */ new Set();
    return fields.filter((field) => {
      if (seen.has(field.key)) return false;
      seen.add(field.key);
      return true;
    });
  };
  const rawPresets = [
    // ── Preset 01 — Minimal Editorial (4.0s / 120f) ──────────────────────────
    {
      id: "chapter-minimal-editorial",
      name: "Minimal Editorial",
      category: "Chapter Titles",
      description: "Clean editorial chapter layout animating prefix label, accent line, masked headline, and subtitle in sequence.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: cardCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Background Media", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.45, durationSeconds: 3.8, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildSharedChapterContentFields(),
        {
          key: "verticalSpacing",
          label: "Vertical Spacing",
          section: "transform",
          type: "slider",
          min: 4,
          max: 36,
          step: 1,
          unit: "px"
        },
        {
          key: "accentLineWidth",
          label: "Accent Line Width",
          section: "appearance",
          type: "slider",
          min: 24,
          max: 320,
          step: 4,
          unit: "px"
        },
        {
          key: "accentLineThickness",
          label: "Accent Line Thickness",
          section: "appearance",
          type: "slider",
          min: 1,
          max: 8,
          step: 0.5,
          unit: "px"
        },
        {
          key: "revealDirection",
          label: "Title Reveal Direction",
          section: "animation",
          type: "select",
          options: REVEAL_DIRECTION_OPTIONS2
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "card",
        chapterPrefix: "CHAPTER",
        chapterNumber: "01",
        title: "Designing With Restraint",
        subtitle: "Precision spacing, subtle hierarchy, and deliberate pacing",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 32,
        safeAreaPct: 8,
        verticalSpacing: 14,
        accentLineWidth: 96,
        accentLineThickness: 3,
        revealDirection: "up",
        ...commonTransformDefaults,
        widthPct: 88,
        heightPct: 76,
        alignment: "left",
        ...commonAppearanceDefaults,
        accentColor: "#a490c2",
        gradient: "linear-gradient(145deg, #0f111a 0%, #1b162d 55%, #2b1e3e 100%)",
        bgColor: "#0f111a",
        bgOpacity: 0.96,
        borderWidth: 0,
        cornerRadius: 0,
        shadowStrength: 0,
        backdropBlur: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Playfair Display", Georgia, serif',
        fontWeight: "700",
        fontSize: 54,
        lineHeight: 1.12,
        letterSpacing: -0.5,
        textAlign: "left",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.95,
        holdDuration: 2.35,
        exitDuration: 0.7,
        stagger: 0.14,
        direction: "up",
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 02 — Oversized Chapter Number (4.0s / 120f) ───────────────────
    {
      id: "chapter-oversized-number",
      name: "Oversized Chapter Number",
      category: "Chapter Titles",
      description: "Monumental chapter numeral layered behind or beside the main headline with opposing kinetic entrances.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: cardCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Background Media", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.48, durationSeconds: 3.8, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildSharedChapterContentFields(),
        {
          key: "numberPadding",
          label: "Number Formatting",
          section: "content",
          type: "select",
          options: [
            { label: "2 Digits (01, 02)", value: "2digit" },
            { label: "3 Digits (001, 002)", value: "3digit" },
            { label: "As Typed (No Pad)", value: "none" }
          ]
        },
        {
          key: "numberLayering",
          label: "Number Layering",
          section: "transform",
          type: "select",
          options: [
            { label: "Behind Headline", value: "behind" },
            { label: "Beside Headline", value: "beside" }
          ]
        },
        {
          key: "numberOffsetX",
          label: "Number Offset X",
          section: "transform",
          type: "slider",
          min: -40,
          max: 40,
          step: 1,
          unit: "%"
        },
        {
          key: "numberOffsetY",
          label: "Number Offset Y",
          section: "transform",
          type: "slider",
          min: -40,
          max: 40,
          step: 1,
          unit: "%"
        },
        {
          key: "numberStyle",
          label: "Number Fill Style",
          section: "appearance",
          type: "select",
          options: [
            { label: "Outlined Stroke Only", value: "outlined" },
            { label: "Solid Fill", value: "solid" },
            { label: "Solid + Outline", value: "both" }
          ]
        },
        {
          key: "numberOpacity",
          label: "Number Opacity",
          section: "appearance",
          type: "slider",
          min: 0.08,
          max: 1,
          step: 0.02
        },
        {
          key: "numberStrokeWidth",
          label: "Number Stroke Width",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 8,
          step: 0.25,
          unit: "px"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "card",
        chapterPrefix: "PART",
        chapterNumber: "2",
        numberPadding: "2digit",
        title: "Momentum & Scale",
        subtitle: "Building visual systems that carry narrative weight",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 30,
        safeAreaPct: 7,
        numberLayering: "behind",
        numberOffsetX: -12,
        numberOffsetY: -6,
        numberStyle: "outlined",
        numberOpacity: 0.34,
        numberStrokeWidth: 2.5,
        ...commonTransformDefaults,
        widthPct: 88,
        heightPct: 80,
        alignment: "center",
        ...commonAppearanceDefaults,
        accentColor: "#818cf8",
        gradient: "linear-gradient(135deg, #111827 0%, #1e1b4b 100%)",
        bgColor: "#0f172a",
        bgOpacity: 0.96,
        borderWidth: 0,
        cornerRadius: 0,
        shadowStrength: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Space Grotesk", Inter, sans-serif',
        fontWeight: "800",
        fontSize: 52,
        lineHeight: 1.1,
        textAlign: "center",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        numberFontSize: 210,
        numberColor: "#a5b4fc",
        prefixColor: "#818cf8",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.9,
        holdDuration: 2.4,
        exitDuration: 0.7,
        direction: "right",
        travelDistance: 52,
        overshoot: 0.35,
        easing: "overshoot"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 03 — Cinematic Chapter (5.0s / 150f) ──────────────────────────
    {
      id: "chapter-cinematic",
      name: "Cinematic Chapter",
      category: "Chapter Titles",
      description: "Atmospheric widescreen chapter title with configurable backdrop dimming, blur, vignette, letterbox bars, and tracking animation.",
      schemaVersion: 2,
      defaultDurationInFrames: 150,
      compatibility: overlayCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Background Media", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 4.2, backgroundStyle: "media" },
      parameterSchema: [
        ...buildSharedChapterContentFields(),
        {
          key: "bgDimming",
          label: "Background Dimming",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 0.95,
          step: 0.05
        },
        {
          key: "showVignette",
          label: "Cinematic Vignette",
          section: "appearance",
          type: "boolean"
        },
        {
          key: "showSeparatorLine",
          label: "Horizontal Separator Line",
          section: "appearance",
          type: "boolean"
        },
        {
          key: "letterboxBars",
          label: "Cinema Letterbox Bars",
          section: "appearance",
          type: "boolean"
        },
        {
          key: "letterboxHeightPct",
          label: "Letterbox Bar Height",
          section: "appearance",
          type: "slider",
          min: 4,
          max: 16,
          step: 0.5,
          unit: "%",
          showWhen: { key: "letterboxBars", equals: true }
        },
        {
          key: "letterSpacingDelta",
          label: "Tracking Expansion",
          section: "animation",
          type: "slider",
          min: 0,
          max: 14,
          step: 0.5,
          unit: "px"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "overlay",
        chapterPrefix: "ACT",
        chapterNumber: "III",
        title: "THE QUIET HORIZON",
        subtitle: "Where light meets natural atmosphere",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 34,
        safeAreaPct: 9,
        bgDimming: 0.52,
        showVignette: true,
        showSeparatorLine: true,
        letterboxBars: true,
        letterboxHeightPct: 9,
        letterSpacingDelta: 5,
        ...commonTransformDefaults,
        widthPct: 86,
        heightPct: 74,
        alignment: "center",
        ...commonAppearanceDefaults,
        accentColor: "#e2e8f0",
        gradient: "linear-gradient(180deg, rgba(15,23,42,0.75) 0%, rgba(15,23,42,0.92) 100%)",
        bgColor: "#090d16",
        bgOpacity: 0.85,
        borderWidth: 0,
        cornerRadius: 0,
        backdropBlur: 3,
        shadowStrength: 0.6,
        ...commonTypographyDefaults,
        fontFamily: '"Playfair Display", Georgia, serif',
        fontWeight: "600",
        fontSize: 48,
        letterSpacing: 3,
        textAlign: "center",
        textTransform: "uppercase",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        prefixColor: "#cbd5e1",
        numberColor: "#f8fafc",
        ...commonAnimationDefaults,
        totalDuration: 5,
        entranceDuration: 1.3,
        holdDuration: 2.7,
        exitDuration: 1,
        direction: "up",
        travelDistance: 22,
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 04 — Floating Chapter Panel (4.0s / 120f) ─────────────────────
    {
      id: "chapter-floating-panel",
      name: "Floating Chapter Panel",
      category: "Chapter Titles",
      description: "Positionable glassmorphic or solid floating card over footage with smooth scale-in and staggered chapter details.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: overlayCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Background Media", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.48, durationSeconds: 3.6, backgroundStyle: "media" },
      parameterSchema: [
        ...buildSharedChapterContentFields(),
        {
          key: "panelPadding",
          label: "Panel Padding",
          section: "transform",
          type: "slider",
          min: 12,
          max: 48,
          step: 2,
          unit: "px"
        },
        {
          key: "panelStartScale",
          label: "Entrance Start Scale",
          section: "animation",
          type: "slider",
          min: 0.6,
          max: 1.1,
          step: 0.02,
          unit: "\xD7"
        },
        {
          key: "useGradientBg",
          label: "Use Gradient Surface",
          section: "appearance",
          type: "boolean"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "overlay",
        chapterPrefix: "SECTION",
        chapterNumber: "04",
        title: "Production Workflow",
        subtitle: "From rough assembly to final color delivery",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 28,
        safeAreaPct: 6,
        panelPadding: 24,
        panelStartScale: 0.88,
        useGradientBg: true,
        ...commonTransformDefaults,
        posX: 0,
        posY: 0,
        widthPct: 64,
        heightPct: 44,
        alignment: "bottom-left",
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        gradient: "linear-gradient(135deg, rgba(15,23,42,0.92) 0%, rgba(30,41,59,0.86) 100%)",
        bgColor: "#0f172a",
        bgOpacity: 0.86,
        borderColor: "#38bdf8",
        borderWidth: 1.5,
        cornerRadius: 18,
        shadowStrength: 0.72,
        backdropBlur: 14,
        ...commonTypographyDefaults,
        fontFamily: '"Plus Jakarta Sans", Inter, sans-serif',
        fontWeight: "700",
        fontSize: 34,
        lineHeight: 1.15,
        textAlign: "left",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        prefixColor: "#38bdf8",
        numberColor: "#f8fafc",
        subtitleFontSize: 16,
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.75,
        holdDuration: 2.65,
        exitDuration: 0.6,
        stagger: 0.12,
        direction: "up",
        travelDistance: 36,
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 05 — Split Layout Chapter (4.0s / 120f) ───────────────────────
    {
      id: "chapter-split-layout",
      name: "Split Layout Chapter",
      category: "Chapter Titles",
      description: "Editorial split-frame composition pairing chapter typography with an independent image or video panel.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: cardCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Split Region Media (Image / Video)", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.48, durationSeconds: 3.8, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildSharedChapterContentFields({ hideBgMedia: true }),
        {
          key: "bgMedia",
          label: "Region Media (Image / Video)",
          section: "content",
          type: "media",
          mediaAccept: "any"
        },
        {
          key: "layoutOrientation",
          label: "Split Layout",
          section: "transform",
          type: "select",
          options: [
            { label: "Horizontal (Left / Right)", value: "horizontal" },
            { label: "Vertical (Top / Bottom)", value: "vertical" }
          ]
        },
        {
          key: "splitRatio",
          label: "Text Region Ratio",
          section: "transform",
          type: "slider",
          min: 25,
          max: 75,
          step: 1,
          unit: "%"
        },
        {
          key: "swapRegions",
          label: "Swap Text & Media Regions",
          section: "transform",
          type: "boolean"
        },
        {
          key: "textPadding",
          label: "Text Region Padding",
          section: "transform",
          type: "slider",
          min: 16,
          max: 72,
          step: 2,
          unit: "px"
        },
        {
          key: "mediaFit",
          label: "Media Fit Mode",
          section: "transform",
          type: "select",
          options: [
            { label: "Cover (Fill)", value: "cover" },
            { label: "Contain", value: "contain" },
            { label: "Stretch", value: "fill" }
          ]
        },
        {
          key: "mediaScale",
          label: "Media Crop Zoom",
          section: "transform",
          type: "slider",
          min: 1,
          max: 2.2,
          step: 0.05,
          unit: "\xD7"
        },
        {
          key: "textPanelBg",
          label: "Text Region Background",
          section: "appearance",
          type: "color"
        },
        {
          key: "mediaPanelBg",
          label: "Media Region Background",
          section: "appearance",
          type: "color"
        },
        {
          key: "dividerWidth",
          label: "Divider Width",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 16,
          step: 1,
          unit: "px"
        },
        {
          key: "dividerColor",
          label: "Divider Color",
          section: "appearance",
          type: "color"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "card",
        chapterPrefix: "CHAPTER",
        chapterNumber: "05",
        title: "Visual Rhythm",
        subtitle: "Balancing editorial motion with breathing room",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 30,
        safeAreaPct: 6,
        layoutOrientation: "horizontal",
        splitRatio: 50,
        swapRegions: false,
        textPadding: 38,
        mediaFit: "cover",
        mediaScale: 1.04,
        textPanelBg: "#121324",
        mediaPanelBg: "#1e293b",
        dividerWidth: 3,
        dividerColor: "#a490c2",
        ...commonTransformDefaults,
        widthPct: 100,
        heightPct: 100,
        alignment: "center",
        ...commonAppearanceDefaults,
        accentColor: "#a490c2",
        bgColor: "#121324",
        bgOpacity: 0.96,
        borderWidth: 0,
        cornerRadius: 0,
        shadowStrength: 0,
        ...commonTypographyDefaults,
        fontFamily: '"Playfair Display", Georgia, serif',
        fontWeight: "700",
        fontSize: 44,
        lineHeight: 1.15,
        textAlign: "left",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.85,
        holdDuration: 2.5,
        exitDuration: 0.65,
        direction: "left",
        easing: "easeInOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    },
    // ── Preset 06 — Chapter Progress (4.0s / 120f) ───────────────────────────
    {
      id: "chapter-progress",
      name: "Chapter Progress",
      category: "Chapter Titles",
      description: "Chapter title paired with an animated segmented or continuous chapter progress bar and optional numeric indicator.",
      schemaVersion: 2,
      defaultDurationInFrames: 120,
      compatibility: overlayCompatibility,
      mediaSlots: [
        { key: "bgMedia", label: "Background Media", accept: "any" },
        { key: "logoMedia", label: "Logo", accept: "image" }
      ],
      previewConfig: { posterFrameRatio: 0.5, durationSeconds: 3.8, backgroundStyle: "dark" },
      parameterSchema: [
        ...buildSharedChapterContentFields(),
        {
          key: "totalChapters",
          label: "Total Chapter Count",
          section: "content",
          type: "number",
          min: 2,
          max: 16,
          step: 1
        },
        {
          key: "currentChapter",
          label: "Current Chapter Index",
          section: "content",
          type: "number",
          min: 1,
          max: 16,
          step: 1
        },
        {
          key: "progressMode",
          label: "Progress Bar Mode",
          section: "content",
          type: "select",
          options: [
            { label: "Segmented Chapters", value: "segmented" },
            { label: "Continuous Line", value: "continuous" }
          ]
        },
        {
          key: "showNumericProgress",
          label: "Show Numeric Progress",
          section: "content",
          type: "boolean"
        },
        {
          key: "numericFormat",
          label: "Numeric Format",
          section: "content",
          type: "select",
          options: [
            { label: "02 / 06 (Fraction)", value: "fraction" },
            { label: "33% (Percentage)", value: "percent" }
          ],
          showWhen: { key: "showNumericProgress", equals: true }
        },
        {
          key: "progressPlacement",
          label: "Progress Position",
          section: "transform",
          type: "select",
          options: [
            { label: "Above Title", value: "top" },
            { label: "Below Title", value: "bottom" }
          ]
        },
        {
          key: "completedColor",
          label: "Completed Segment Color",
          section: "appearance",
          type: "color"
        },
        {
          key: "activeColor",
          label: "Active Segment Color",
          section: "appearance",
          type: "color"
        },
        {
          key: "remainingColor",
          label: "Remaining Track Color",
          section: "appearance",
          type: "color"
        },
        {
          key: "segmentGap",
          label: "Segment Gap",
          section: "appearance",
          type: "slider",
          min: 2,
          max: 24,
          step: 1,
          unit: "px",
          showWhen: { key: "progressMode", equals: "segmented" }
        },
        {
          key: "barThickness",
          label: "Progress Bar Thickness",
          section: "appearance",
          type: "slider",
          min: 3,
          max: 20,
          step: 1,
          unit: "px"
        },
        {
          key: "barRadius",
          label: "Bar Corner Radius",
          section: "appearance",
          type: "slider",
          min: 0,
          max: 16,
          step: 1,
          unit: "px"
        },
        {
          key: "progressDuration",
          label: "Progress Fill Duration",
          section: "animation",
          type: "slider",
          min: 0.2,
          max: 2.5,
          step: 0.05,
          unit: "s"
        },
        ...buildTransformFields2(),
        ...buildAppearanceFields2(),
        ...buildTypographyFields2(),
        ...buildIndependentChapterTypographyFields(),
        ...buildAnimationFields2()
      ],
      defaultValues: {
        presentationMode: "card",
        chapterPrefix: "MODULE",
        chapterNumber: "03",
        title: "Timeline Architecture",
        subtitle: "Structuring multi-track motion narratives",
        textDirection: "auto",
        bgMedia: "",
        logoMedia: "",
        logoSize: 28,
        safeAreaPct: 8,
        totalChapters: 6,
        currentChapter: 3,
        progressMode: "segmented",
        showNumericProgress: true,
        numericFormat: "fraction",
        progressPlacement: "bottom",
        completedColor: "#4f46e5",
        activeColor: "#38bdf8",
        remainingColor: "#334155",
        segmentGap: 8,
        barThickness: 8,
        barRadius: 6,
        progressDuration: 0.9,
        ...commonTransformDefaults,
        widthPct: 84,
        heightPct: 70,
        alignment: "center",
        ...commonAppearanceDefaults,
        accentColor: "#38bdf8",
        gradient: "linear-gradient(145deg, #0b1120 0%, #172033 100%)",
        bgColor: "#0b1120",
        bgOpacity: 0.95,
        borderColor: "#38bdf8",
        borderWidth: 0,
        cornerRadius: 12,
        shadowStrength: 0.35,
        ...commonTypographyDefaults,
        fontFamily: '"Space Grotesk", Inter, sans-serif',
        fontWeight: "700",
        fontSize: 44,
        lineHeight: 1.15,
        textAlign: "left",
        textColor: "#f8fafc",
        ...SHARED_CHAPTER_TYPOGRAPHY_DEFAULTS,
        prefixColor: "#38bdf8",
        numberColor: "#e2e8f0",
        ...commonAnimationDefaults,
        totalDuration: 4,
        entranceDuration: 0.85,
        holdDuration: 2.5,
        exitDuration: 0.65,
        direction: "up",
        easing: "easeOutCubic"
      },
      evaluateAnimation: evaluateStandardPresetAnimation
    }
  ];
  return rawPresets.map((preset) => ({
    ...preset,
    parameterSchema: dedupeFields2(preset.parameterSchema)
  }));
}

// src/presets/ytStyles.ts
var YT_DESIGN_STYLE_OPTIONS = [
  { label: "Preset Default / Custom", value: "custom" },
  { label: "Classic YouTube", value: "classic-youtube" },
  { label: "Modern Minimal", value: "modern-minimal" },
  { label: "Rounded Soft UI", value: "rounded-soft" },
  { label: "Glassmorphism", value: "glassmorphism" },
  { label: "Bold Typography", value: "bold-typography" },
  { label: "Retro Pixel", value: "retro-pixel" },
  { label: "Neon Gaming", value: "neon-gaming" },
  { label: "Hand-Drawn", value: "hand-drawn" },
  { label: "Monochrome", value: "monochrome" },
  { label: "Cinematic", value: "cinematic" },
  { label: "Corporate", value: "corporate" }
];

// src/presets/youtubeDefinitions.ts
var CURSOR_STYLE_OPTIONS = [
  { label: "Pointer Arrow", value: "pointer" },
  { label: "Pointer Hand", value: "hand" },
  { label: "Retro Pixel", value: "pixel" },
  { label: "Hidden", value: "none" }
];
var ENTRY_STYLE_OPTIONS = [
  { label: "Spring", value: "spring" },
  { label: "Pop / Overshoot", value: "pop" },
  { label: "Slide", value: "slide" },
  { label: "Scale", value: "scale" },
  { label: "Fade", value: "fade" },
  { label: "Bounce", value: "bounce" },
  { label: "Elastic", value: "elastic" },
  { label: "Mask Reveal", value: "mask" },
  { label: "Blur Fade", value: "blur" },
  { label: "Stagger", value: "stagger" }
];
var EXIT_STYLE_OPTIONS = [
  { label: "Fade", value: "fade" },
  { label: "Slide", value: "slide" },
  { label: "Scale Out", value: "scale" },
  { label: "Blur Fade", value: "blur" },
  { label: "Mask Wipe", value: "mask" },
  { label: "None (Hold to End)", value: "none" }
];
var LIFECYCLE_MODE_OPTIONS = [
  { label: "Complete (Intro \u2192 Hold \u2192 Outro)", value: "complete" },
  { label: "Intro Only", value: "intro-only" },
  { label: "Hold Only", value: "hold-only" },
  { label: "Outro Only", value: "outro-only" }
];
function dedupeFields(fields) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const field of fields) {
    if (seen.has(field.key)) continue;
    seen.add(field.key);
    out.push(field);
  }
  return out;
}
function buildYouTubeCommonFields(shared) {
  return [
    {
      key: "designStyle",
      label: "Design Style Variation",
      section: "appearance",
      groupLabel: "Style Variation",
      type: "select",
      options: YT_DESIGN_STYLE_OPTIONS
    },
    {
      key: "scaleX",
      label: "Width Scale (X)",
      section: "transform",
      displaySection: "layout",
      groupLabel: "Layout & Dimensions",
      type: "slider",
      min: 0.5,
      max: 1.8,
      step: 0.02,
      unit: "\xD7"
    },
    {
      key: "scaleY",
      label: "Height Scale (Y)",
      section: "transform",
      displaySection: "layout",
      groupLabel: "Layout & Dimensions",
      type: "slider",
      min: 0.5,
      max: 1.8,
      step: 0.02,
      unit: "\xD7"
    },
    {
      key: "safeAreaMarginPct",
      label: "Safe Margin Padding",
      section: "transform",
      displaySection: "layout",
      groupLabel: "Layout & Dimensions",
      type: "slider",
      min: 2,
      max: 16,
      step: 0.5,
      unit: "%"
    },
    {
      key: "lifecycleMode",
      label: "Lifecycle Mode",
      section: "animation",
      groupLabel: "Lifecycle & Easing",
      type: "select",
      options: LIFECYCLE_MODE_OPTIONS
    },
    {
      key: "entryStyle",
      label: "Entry Animation Style",
      section: "animation",
      groupLabel: "Lifecycle & Easing",
      type: "select",
      options: ENTRY_STYLE_OPTIONS
    },
    {
      key: "exitStyle",
      label: "Exit Animation Style",
      section: "animation",
      groupLabel: "Lifecycle & Easing",
      type: "select",
      options: EXIT_STYLE_OPTIONS
    },
    {
      key: "animationSpeed",
      label: "Animation Speed",
      section: "animation",
      groupLabel: "Lifecycle & Easing",
      type: "slider",
      min: 0.5,
      max: 2.5,
      step: 0.05,
      unit: "\xD7"
    },
    {
      key: "sfxEnabled",
      label: "Enable Sound Effect",
      section: "animation",
      displaySection: "advanced",
      groupLabel: "Sound Effects (Optional)",
      type: "boolean"
    },
    {
      key: "sfxAssetId",
      label: "Audio Asset",
      section: "animation",
      displaySection: "advanced",
      groupLabel: "Sound Effects (Optional)",
      type: "media",
      mediaAccept: "audio",
      showWhen: { key: "sfxEnabled", equals: true }
    },
    {
      key: "sfxVolume",
      label: "SFX Volume",
      section: "animation",
      displaySection: "advanced",
      groupLabel: "Sound Effects (Optional)",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.05,
      showWhen: { key: "sfxEnabled", equals: true }
    },
    {
      key: "sfxDelaySec",
      label: "SFX Trigger Offset",
      section: "animation",
      displaySection: "advanced",
      groupLabel: "Sound Effects (Optional)",
      type: "slider",
      min: 0,
      max: 4,
      step: 0.05,
      unit: "s",
      showWhen: { key: "sfxEnabled", equals: true }
    },
    {
      key: "sfxMuted",
      label: "Mute SFX",
      section: "animation",
      displaySection: "advanced",
      groupLabel: "Sound Effects (Optional)",
      type: "boolean",
      showWhen: { key: "sfxEnabled", equals: true }
    },
    ...shared.buildTransformFields().filter((f) => f.key !== "widthPct" && f.key !== "heightPct"),
    ...shared.buildAppearanceFields().filter((f) => f.key !== "gradient"),
    ...shared.buildTypographyFields().filter((f) => f.key !== "textAlign" && f.key !== "textStrokeColor" && f.key !== "textStrokeWidth"),
    ...shared.buildAnimationFields()
  ];
}
var COMMON_YT_DEFAULTS = {
  designStyle: "custom",
  scaleX: 1,
  scaleY: 1,
  safeAreaMarginPct: 5,
  lifecycleMode: "complete",
  entryStyle: "spring",
  exitStyle: "fade",
  animationSpeed: 1,
  sfxEnabled: false,
  sfxAssetId: "",
  sfxVolume: 0.8,
  sfxDelaySec: 0.4,
  sfxMuted: false
};
function makeYouTubePreset(shared, config) {
  const durationSec = Number((config.durationFrames / 30).toFixed(2));
  const defaults = {
    ...shared.commonTransformDefaults,
    ...shared.commonAppearanceDefaults,
    ...shared.commonTypographyDefaults,
    ...shared.commonAnimationDefaults,
    ...COMMON_YT_DEFAULTS,
    alignment: "bottom-center",
    posY: -6,
    totalDuration: durationSec,
    ...config.defaults
  };
  return {
    id: config.id,
    name: config.name,
    category: "YouTube Motion Graphics",
    subcategory: config.subcategory,
    tags: config.tags,
    description: config.description,
    schemaVersion: 1,
    defaultDurationInFrames: config.durationFrames,
    compatibility: {
      kind: "overlay",
      allowedTrackTypes: ["motion"]
    },
    mediaSlots: config.mediaSlots ?? [],
    previewConfig: {
      posterFrameRatio: config.posterRatio ?? 0.56,
      durationSeconds: Math.min(5, durationSec),
      backgroundStyle: config.backgroundStyle ?? "media"
    },
    parameterSchema: dedupeFields([...config.fields, ...buildYouTubeCommonFields(shared)]),
    defaultValues: defaults,
    evaluateAnimation: evaluateStandardPresetAnimation
  };
}
function createYouTubePresets(shared) {
  return [
    // ── Preset 01 — Classic Subscribe Button (4s / 120f) ──────────────────────
    makeYouTubePreset(shared, {
      id: "yt-classic-subscribe",
      name: "Classic Subscribe Button",
      subcategory: "Subscribe",
      tags: ["subscribe", "youtube", "cta", "bell", "cursor", "button"],
      description: "YouTube-style animated subscribe button with cursor click, ripple, Subscribe \u2192 Subscribed state transition, and optional bell activation.",
      durationFrames: 120,
      fields: [
        { key: "subscribeText", label: "Subscribe Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Subscribed Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "showYouTubeIcon", label: "YouTube Play Icon", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showBell", label: "Activate Bell", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "buttonWidth", label: "Min Button Width", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 140, max: 420, step: 4, unit: "px" },
        { key: "buttonHeight", label: "Button Height", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 38, max: 96, step: 2, unit: "px" },
        { key: "subscribedColor", label: "Subscribed Fill", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.2, max: 0.72, step: 0.02 },
        { key: "bellTiming", label: "Bell Ring Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.35, max: 0.85, step: 0.02, showWhen: { key: "showBell", equals: true } },
        { key: "showRipple", label: "Click Ripple", section: "appearance", groupLabel: "Effects", type: "boolean" }
      ],
      defaults: {
        subscribeText: "Subscribe",
        subscribedText: "Subscribed",
        showYouTubeIcon: true,
        showBell: true,
        buttonWidth: 210,
        buttonHeight: 54,
        accentColor: "#ff0033",
        subscribedColor: "#272727",
        textColor: "#ffffff",
        bgColor: "#111111",
        cornerRadius: 28,
        fontSize: 20,
        fontWeight: "700",
        cursorStyle: "pointer",
        clickTiming: 0.42,
        bellTiming: 0.62,
        showRipple: true,
        entryStyle: "spring",
        exitStyle: "fade",
        entranceDuration: 0.55,
        holdDuration: 2.85,
        exitDuration: 0.6
      }
    }),
    // ── Preset 02 — Minimal Subscribe Pill (3.5s / 105f) ──────────────────────
    makeYouTubePreset(shared, {
      id: "yt-minimal-subscribe-pill",
      name: "Minimal Subscribe Pill",
      subcategory: "Subscribe",
      tags: ["subscribe", "minimal", "pill", "checkmark", "clean"],
      description: "Clean modern subscribe pill expanding smoothly with cursor click and animated checkmark confirmation.",
      durationFrames: 105,
      fields: [
        { key: "subscribeText", label: "Subscribe Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Confirmed Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "showCheckmark", label: "Checkmark Reveal", section: "content", groupLabel: "Content", type: "boolean" },
        {
          key: "pillStyle",
          label: "Pill Variant",
          section: "appearance",
          groupLabel: "Style & Colors",
          type: "select",
          options: [
            { label: "Solid Pill", value: "solid" },
            { label: "Outlined", value: "outlined" },
            { label: "Transparent", value: "transparent" }
          ]
        },
        { key: "subscribedColor", label: "Active Fill Color", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.22, max: 0.72, step: 0.02 },
        { key: "springIntensity", label: "Spring Pop", section: "animation", groupLabel: "Lifecycle & Easing", type: "slider", min: 0, max: 1, step: 0.05 }
      ],
      defaults: {
        subscribeText: "Subscribe",
        subscribedText: "Subscribed",
        showCheckmark: true,
        pillStyle: "solid",
        accentColor: "#ffffff",
        subscribedColor: "#10b981",
        textColor: "#0f0f0f",
        borderColor: "#ffffff",
        borderWidth: 2,
        cornerRadius: 999,
        fontSize: 18,
        fontWeight: "700",
        cursorStyle: "hand",
        clickTiming: 0.45,
        springIntensity: 0.55,
        entryStyle: "spring",
        exitStyle: "slide",
        entranceDuration: 0.55,
        holdDuration: 2.45,
        exitDuration: 0.5
      }
    }),
    // ── Preset 03 — Creator Channel Subscribe Card (5s / 150f) ────────────────
    makeYouTubePreset(shared, {
      id: "yt-creator-subscribe-card",
      name: "Creator Channel Subscribe Card",
      subcategory: "Subscribe",
      tags: ["creator", "channel", "avatar", "profile", "subscribe", "verified", "rtl"],
      description: "Channel identity card with avatar, creator name, handle, optional subscriber count, verification badge, and subscribe CTA.",
      durationFrames: 150,
      mediaSlots: [{ key: "avatarMedia", label: "Channel Avatar", accept: "image" }],
      fields: [
        { key: "avatarMedia", label: "Channel Avatar", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "channelName", label: "Channel Name", section: "content", groupLabel: "Content", type: "text" },
        { key: "handleText", label: "Handle (@channel)", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscriberCount", label: "Subscriber Count", section: "content", groupLabel: "Content", type: "text" },
        { key: "showSubscriberCount", label: "Show Subscriber Count", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "verifiedBadge", label: "Verification Badge", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "subscribeText", label: "Button Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Subscribed Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "showBell", label: "Notification Bell", section: "content", groupLabel: "Content", type: "boolean" },
        {
          key: "layoutDirection",
          label: "Layout Direction",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "LTR (Left to Right)", value: "ltr" },
            { label: "RTL (Right to Left)", value: "rtl" }
          ]
        },
        { key: "cardWidth", label: "Card Min Width", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 280, max: 640, step: 8, unit: "px" },
        { key: "subscribedColor", label: "Subscribed Fill", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.25, max: 0.72, step: 0.02 }
      ],
      defaults: {
        avatarMedia: "",
        channelName: "Creator Studio",
        handleText: "@creatorstudio",
        subscriberCount: "420K subscribers",
        showSubscriberCount: true,
        verifiedBadge: true,
        subscribeText: "Subscribe",
        subscribedText: "Subscribed",
        showBell: true,
        layoutDirection: "ltr",
        cardWidth: 440,
        accentColor: "#ff0033",
        subscribedColor: "#272727",
        bgColor: "#121216",
        bgOpacity: 0.94,
        textColor: "#ffffff",
        borderColor: "#2e2e38",
        borderWidth: 1,
        cornerRadius: 18,
        fontSize: 18,
        cursorStyle: "pointer",
        clickTiming: 0.48,
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 04 — Like Button Pop (2.5s / 75f) ──────────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-like-pop",
      name: "Like Button Pop",
      subcategory: "Likes & Reactions",
      tags: ["like", "thumbs up", "counter", "particles", "pop"],
      description: "Animated thumbs-up icon popping into filled state with optional animated counter and celebratory particle burst.",
      durationFrames: 75,
      fields: [
        { key: "labelText", label: "Optional Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "showCounter", label: "Show Animated Counter", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "startCount", label: "Start Count", section: "content", groupLabel: "Content", type: "number", min: 0, max: 9999999, step: 1, showWhen: { key: "showCounter", equals: true } },
        { key: "endCount", label: "End Count", section: "content", groupLabel: "Content", type: "number", min: 0, max: 9999999, step: 1, showWhen: { key: "showCounter", equals: true } },
        {
          key: "bgShape",
          label: "Background Shape",
          section: "appearance",
          groupLabel: "Style & Colors",
          type: "select",
          options: [
            { label: "Pill", value: "pill" },
            { label: "Circle", value: "circle" },
            { label: "Rounded Card", value: "rounded" },
            { label: "Transparent", value: "none" }
          ]
        },
        { key: "activeColor", label: "Active Thumb Color", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "showParticles", label: "Particle Burst", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "particleCount", label: "Particle Count", section: "appearance", groupLabel: "Effects", type: "slider", min: 4, max: 32, step: 1, showWhen: { key: "showParticles", equals: true } },
        { key: "bounceScale", label: "Bounce Intensity", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.1, max: 0.8, step: 0.05 },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.2, max: 0.7, step: 0.02 }
      ],
      defaults: {
        labelText: "Like",
        showCounter: true,
        startCount: 1249,
        endCount: 1250,
        bgShape: "pill",
        activeColor: "#3ea6ff",
        accentColor: "#3ea6ff",
        bgColor: "#18181b",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#3f3f46",
        borderWidth: 1,
        cornerRadius: 999,
        showParticles: true,
        particleCount: 14,
        bounceScale: 0.35,
        cursorStyle: "pointer",
        clickTiming: 0.4,
        fontSize: 20,
        entryStyle: "pop",
        exitStyle: "fade",
        entranceDuration: 0.4,
        holdDuration: 1.65,
        exitDuration: 0.45
      }
    }),
    // ── Preset 05 — Notification Bell Ring (3s / 90f) ─────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-bell-ring",
      name: "Notification Bell Ring",
      subcategory: "Notifications",
      tags: ["bell", "notification", "ring", "swing", "alert"],
      description: "Swinging notification bell rotating around an upper pivot with sound wave rings, click transition, and burst particles.",
      durationFrames: 90,
      fields: [
        { key: "bellLabel", label: "Badge Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "showLabel", label: "Show Badge Text", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "inactiveColor", label: "Inactive Color", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "activeColor", label: "Active Bell Color", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "ringCount", label: "Ring Cycles", section: "animation", groupLabel: "Interaction", type: "slider", min: 1, max: 6, step: 1 },
        { key: "swingAngle", label: "Max Swing Angle", section: "animation", groupLabel: "Interaction", type: "slider", min: 6, max: 36, step: 1, unit: "\xB0" },
        { key: "ringDamping", label: "Damping Decay", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.5, max: 4, step: 0.1 },
        { key: "showRingLines", label: "Ringing Sound Lines", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "showRipple", label: "Circular Ripple", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "showParticles", label: "Sparkle Particles", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Activation Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.18, max: 0.65, step: 0.02 }
      ],
      defaults: {
        bellLabel: "All Notifications",
        showLabel: true,
        inactiveColor: "#a1a1aa",
        activeColor: "#facc15",
        accentColor: "#facc15",
        bgColor: "#141418",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#3f3f46",
        borderWidth: 1,
        cornerRadius: 999,
        ringCount: 3,
        swingAngle: 22,
        ringDamping: 2,
        showRingLines: true,
        showRipple: true,
        showParticles: true,
        cursorStyle: "pointer",
        clickTiming: 0.34,
        fontSize: 17,
        entranceDuration: 0.45,
        holdDuration: 2.05,
        exitDuration: 0.5
      }
    }),
    // ── Preset 06 — Full Engagement Bar (6s / 180f) ───────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-engagement-bar",
      name: "Full Engagement Bar",
      subcategory: "Engagement",
      tags: ["engagement", "like", "subscribe", "bell", "comment", "share", "bar"],
      description: "Synchronized YouTube engagement bar combining Like, Dislike, Subscribe, Bell, Comment, and Share with sequential cursor clicks.",
      durationFrames: 180,
      fields: [
        { key: "showLike", label: "Show Like", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "showDislike", label: "Show Dislike", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "showSubscribe", label: "Show Subscribe", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "showBell", label: "Show Bell", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "showComment", label: "Show Comment", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "showShare", label: "Show Share", section: "content", groupLabel: "Action Toggles", type: "boolean" },
        { key: "likeCountText", label: "Like Count Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribeText", label: "Subscribe Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Subscribed Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "commentCountText", label: "Comment Label", section: "content", groupLabel: "Content", type: "text" },
        {
          key: "actionOrder",
          label: "Action Order",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Like \xB7 Subscribe \xB7 Bell \xB7 Comment \xB7 Share", value: "classic" },
            { label: "Subscribe \xB7 Bell \xB7 Like \xB7 Comment \xB7 Share", value: "subscribe-first" }
          ]
        },
        { key: "itemSpacing", label: "Button Spacing", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 4, max: 28, step: 1, unit: "px" },
        { key: "activeAccentColor", label: "Highlight Accent", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "actionDelay", label: "Sequential Step Delay", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.2, max: 1.2, step: 0.05, unit: "s" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS }
      ],
      defaults: {
        showLike: true,
        showDislike: false,
        showSubscribe: true,
        showBell: true,
        showComment: true,
        showShare: true,
        likeCountText: "24K",
        subscribeText: "Subscribe",
        subscribedText: "Subscribed",
        commentCountText: "Comment",
        actionOrder: "classic",
        itemSpacing: 10,
        activeAccentColor: "#3ea6ff",
        accentColor: "#ff0033",
        bgColor: "#121216",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#2e2e36",
        borderWidth: 1,
        cornerRadius: 999,
        backdropBlur: 12,
        actionDelay: 0.55,
        cursorStyle: "pointer",
        fontSize: 15,
        entranceDuration: 0.65,
        holdDuration: 4.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 07 — Comment Call to Action (4s / 120f) ────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-comment-cta",
      name: "Comment Call to Action",
      subcategory: "Comments",
      tags: ["comment", "cta", "bubble", "typing", "typewriter", "question"],
      description: "Animated speech bubble prompt with typing dots, tail pointer, and optional character-by-character typewriter reveal.",
      durationFrames: 120,
      fields: [
        { key: "promptText", label: "Main Prompt Text", section: "content", groupLabel: "Content", type: "textarea" },
        { key: "secondaryText", label: "Secondary Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "showSecondaryText", label: "Show Secondary Text", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showCommentIcon", label: "Comment Icon", section: "content", groupLabel: "Content", type: "boolean" },
        {
          key: "bubbleTail",
          label: "Bubble Tail Direction",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Bottom Left", value: "bottom-left" },
            { label: "Bottom Right", value: "bottom-right" },
            { label: "Left", value: "left" },
            { label: "Right", value: "right" },
            { label: "None", value: "none" }
          ]
        },
        { key: "typingDots", label: "Typing Indicator Dots", section: "animation", groupLabel: "Interaction", type: "boolean" },
        { key: "typewriterReveal", label: "Character Typewriter Reveal", section: "animation", groupLabel: "Interaction", type: "boolean" },
        { key: "typingSpeed", label: "Typewriter Speed", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.4, max: 2.5, step: 0.1, unit: "\xD7", showWhen: { key: "typewriterReveal", equals: true } }
      ],
      defaults: {
        promptText: "What do you think? Drop a comment below!",
        secondaryText: "I read and reply to every comment",
        showSecondaryText: true,
        showCommentIcon: true,
        bubbleTail: "bottom-left",
        typingDots: true,
        typewriterReveal: true,
        typingSpeed: 1.2,
        accentColor: "#3ea6ff",
        bgColor: "#18181f",
        bgOpacity: 0.95,
        textColor: "#ffffff",
        borderColor: "#3ea6ff",
        borderWidth: 1.5,
        cornerRadius: 18,
        fontSize: 18,
        entranceDuration: 0.55,
        holdDuration: 2.9,
        exitDuration: 0.55
      }
    }),
    // ── Preset 08 — Featured Comment Card (5s / 150f) ─────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-featured-comment",
      name: "Featured Comment Card",
      subcategory: "Comments",
      tags: ["comment", "pinned", "featured", "heart", "creator", "viewer"],
      description: "YouTube-inspired viewer comment card with avatar, username, pinned badge, multiline wrapped text, likes, and creator heart.",
      durationFrames: 150,
      mediaSlots: [{ key: "avatarMedia", label: "Commenter Avatar", accept: "image" }],
      fields: [
        { key: "avatarMedia", label: "Commenter Avatar", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "username", label: "Username", section: "content", groupLabel: "Content", type: "text" },
        { key: "commentText", label: "Comment Body", section: "content", groupLabel: "Content", type: "textarea" },
        { key: "timestampText", label: "Timestamp", section: "content", groupLabel: "Content", type: "text" },
        { key: "likeCountText", label: "Like Count", section: "content", groupLabel: "Content", type: "text" },
        { key: "showPinnedBadge", label: "Show Pinned Indicator", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "pinnedLabel", label: "Pinned Text", section: "content", groupLabel: "Content", type: "text", showWhen: { key: "showPinnedBadge", equals: true } },
        { key: "showVerifiedBadge", label: "Verified User", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showCreatorHeart", label: "Creator Heart Badge", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showHighlightShimmer", label: "Highlight Sweep", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "cardWidth", label: "Card Max Width", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 300, max: 720, step: 10, unit: "px" }
      ],
      defaults: {
        avatarMedia: "",
        username: "@alex_creates",
        commentText: "That transition breakdown at 02:14 completely leveled up my editing workflow. Best tutorial this year!",
        timestampText: "2 hours ago",
        likeCountText: "1.4K",
        showPinnedBadge: true,
        pinnedLabel: "Pinned by Creator",
        showVerifiedBadge: true,
        showCreatorHeart: true,
        showHighlightShimmer: true,
        cardWidth: 520,
        accentColor: "#ff0033",
        bgColor: "#131318",
        bgOpacity: 0.94,
        textColor: "#f8fafc",
        borderColor: "#2e2e3a",
        borderWidth: 1,
        cornerRadius: 16,
        backdropBlur: 12,
        fontSize: 16,
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 09 — Share Animation (3s / 90f) ────────────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-share-animation",
      name: "Share Animation",
      subcategory: "Engagement",
      tags: ["share", "social", "radial", "expand", "arrow"],
      description: "Animated Share CTA pill that expands social/copy icons horizontally, vertically, or radially with staggered motion.",
      durationFrames: 90,
      fields: [
        { key: "shareLabel", label: "Share Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "showLabel", label: "Show Share Label", section: "content", groupLabel: "Content", type: "boolean" },
        {
          key: "layoutPattern",
          label: "Expansion Layout",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Horizontal Expand", value: "horizontal" },
            { label: "Vertical Stack", value: "vertical" },
            { label: "Radial Burst", value: "radial" }
          ]
        },
        { key: "expansionDistance", label: "Expansion Spread", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 40, max: 160, step: 4, unit: "px" },
        { key: "iconSize", label: "Social Icon Size", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 26, max: 56, step: 2, unit: "px" },
        { key: "showCopyLink", label: "Include YouTube / Link", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showInstagram", label: "Include Instagram", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showX", label: "Include X", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showDiscord", label: "Include Discord", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "iconRotation", label: "Spin-In Rotation", section: "animation", groupLabel: "Interaction", type: "slider", min: 0, max: 180, step: 5, unit: "\xB0" },
        { key: "showRipple", label: "Trigger Ripple", section: "appearance", groupLabel: "Effects", type: "boolean" }
      ],
      defaults: {
        shareLabel: "Share",
        showLabel: true,
        layoutPattern: "horizontal",
        expansionDistance: 72,
        iconSize: 38,
        showCopyLink: true,
        showInstagram: true,
        showX: true,
        showDiscord: true,
        iconRotation: 24,
        showRipple: true,
        accentColor: "#6366f1",
        bgColor: "#15151d",
        bgOpacity: 0.94,
        textColor: "#ffffff",
        borderColor: "#3f3f4e",
        borderWidth: 1,
        cornerRadius: 999,
        fontSize: 17,
        entranceDuration: 0.5,
        holdDuration: 2,
        exitDuration: 0.5
      }
    }),
    // ── Preset 10 — Social Media Lower Third (4s / 120f) ──────────────────────
    makeYouTubePreset(shared, {
      id: "yt-social-lower-third",
      name: "Social Media Lower Third",
      subcategory: "Social Media",
      tags: ["social", "instagram", "tiktok", "x", "twitch", "discord", "lower third"],
      description: "Multi-platform social lower third supporting Instagram, TikTok, X, YouTube, Twitch, Discord, Facebook, or custom icon upload.",
      durationFrames: 120,
      mediaSlots: [{ key: "customPlatformIcon", label: "Custom Platform Icon", accept: "image" }],
      fields: [
        {
          key: "platform",
          label: "Social Platform",
          section: "content",
          groupLabel: "Content",
          type: "select",
          options: [
            { label: "Instagram", value: "instagram" },
            { label: "TikTok", value: "tiktok" },
            { label: "X (Twitter)", value: "x" },
            { label: "YouTube", value: "youtube" },
            { label: "Twitch", value: "twitch" },
            { label: "Discord", value: "discord" },
            { label: "Facebook", value: "facebook" },
            { label: "Custom Upload", value: "custom" }
          ]
        },
        {
          key: "customPlatformIcon",
          label: "Custom Icon Image",
          section: "content",
          groupLabel: "Media",
          type: "media",
          mediaAccept: "image",
          showWhen: { key: "platform", equals: "custom" }
        },
        { key: "handleText", label: "Handle / Username", section: "content", groupLabel: "Content", type: "text" },
        { key: "ctaText", label: "Follow CTA", section: "content", groupLabel: "Content", type: "text" },
        { key: "usePlatformColor", label: "Use Platform Brand Color", section: "appearance", groupLabel: "Style & Colors", type: "boolean" },
        {
          key: "bgShape",
          label: "Container Shape",
          section: "appearance",
          groupLabel: "Style & Colors",
          type: "select",
          options: [
            { label: "Pill", value: "pill" },
            { label: "Card", value: "card" },
            { label: "Sleek Banner", value: "banner" }
          ]
        },
        { key: "showAccentLine", label: "Accent Strip", section: "appearance", groupLabel: "Style & Colors", type: "boolean" },
        { key: "iconSize", label: "Icon Size", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 20, max: 52, step: 2, unit: "px" }
      ],
      defaults: {
        platform: "instagram",
        customPlatformIcon: "",
        handleText: "@studio.creator",
        ctaText: "Follow on Instagram",
        usePlatformColor: true,
        bgShape: "pill",
        showAccentLine: true,
        iconSize: 28,
        alignment: "bottom-left",
        posX: 4,
        posY: -6,
        accentColor: "#e1306c",
        bgColor: "#111116",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#ffffff",
        borderWidth: 1,
        cornerRadius: 999,
        fontSize: 18,
        entryStyle: "slide",
        direction: "right",
        entranceDuration: 0.55,
        holdDuration: 2.9,
        exitDuration: 0.55
      }
    }),
    // ── Preset 11 — Glassmorphism Engagement Card (5s / 150f) ─────────────────
    makeYouTubePreset(shared, {
      id: "yt-glass-engagement",
      name: "Glassmorphism Engagement Card",
      subcategory: "Engagement",
      tags: ["glass", "frosted", "blur", "shimmer", "like", "subscribe", "bell"],
      description: "Frosted glassmorphism card with Like, Subscribe, and Bell controls, ambient floating motion, border highlight, and shimmer sweep.",
      durationFrames: 150,
      fields: [
        { key: "titleText", label: "Card Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "subtitleText", label: "Card Subtitle", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribeText", label: "Subscribe Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Subscribed Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "likeCountText", label: "Like Count", section: "content", groupLabel: "Content", type: "text" },
        { key: "borderHighlightColor", label: "Specular Border Tint", section: "appearance", groupLabel: "Effects", type: "color" },
        { key: "borderOpacity", label: "Border Highlight Opacity", section: "appearance", groupLabel: "Effects", type: "slider", min: 0, max: 1, step: 0.05 },
        { key: "shimmerEnabled", label: "Glass Shimmer Sweep", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "shimmerSpeed", label: "Shimmer Speed", section: "appearance", groupLabel: "Effects", type: "slider", min: 0.4, max: 2.5, step: 0.1, showWhen: { key: "shimmerEnabled", equals: true } },
        { key: "floatingAmplitude", label: "Floating Drift", section: "animation", groupLabel: "Effects", type: "slider", min: 0, max: 16, step: 1, unit: "px" },
        { key: "cursorStyle", label: "Cursor Style", section: "animation", groupLabel: "Interaction", type: "select", options: CURSOR_STYLE_OPTIONS },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.25, max: 0.72, step: 0.02 }
      ],
      defaults: {
        titleText: "Enjoying this video?",
        subtitleText: "Tap Like & Subscribe to support",
        subscribeText: "Subscribe",
        subscribedText: "Subscribed",
        likeCountText: "18.2K",
        designStyle: "glassmorphism",
        accentColor: "#60a5fa",
        bgColor: "#0f172a",
        bgOpacity: 0.46,
        backdropBlur: 18,
        borderHighlightColor: "#ffffff",
        borderOpacity: 0.35,
        borderWidth: 1.5,
        cornerRadius: 22,
        shimmerEnabled: true,
        shimmerSpeed: 1,
        floatingAmplitude: 5,
        cursorStyle: "hand",
        clickTiming: 0.46,
        textColor: "#f8fafc",
        fontSize: 17,
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 12 — Retro Pixel Subscribe (3.5s / 105f) ───────────────────────
    makeYouTubePreset(shared, {
      id: "yt-retro-pixel-subscribe",
      name: "Retro Pixel Subscribe",
      subcategory: "Subscribe",
      tags: ["retro", "pixel", "8bit", "arcade", "gaming", "subscribe"],
      description: "Crisp 8-bit pixel subscribe button with stepped quantization, chunky pixel border, pixel cursor, scanlines, and pixel particle burst.",
      durationFrames: 105,
      fields: [
        { key: "subscribeText", label: "Subscribe Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedText", label: "Subscribed Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribedColor", label: "Active Pixel Fill", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "stepCount", label: "Stepped Animation Steps", section: "animation", groupLabel: "Effects", type: "slider", min: 8, max: 32, step: 1 },
        { key: "pixelBorderWidth", label: "Pixel Border Scale", section: "appearance", groupLabel: "Effects", type: "slider", min: 2, max: 8, step: 1, unit: "px" },
        { key: "showPixelCursor", label: "Pixel Cursor", section: "animation", groupLabel: "Interaction", type: "boolean" },
        { key: "showScanlines", label: "CRT Scanlines", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "showPixelParticles", label: "Pixel Burst Particles", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "glitchOffset", label: "Glitch Jitter", section: "animation", groupLabel: "Effects", type: "slider", min: 0, max: 12, step: 1, unit: "px" },
        { key: "clickTiming", label: "Click Timing", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.25, max: 0.7, step: 0.02 }
      ],
      defaults: {
        subscribeText: "SUBSCRIBE",
        subscribedText: "SUBSCRIBED!",
        accentColor: "#ff3355",
        subscribedColor: "#22c55e",
        bgColor: "#16162a",
        textColor: "#ffffff",
        borderColor: "#f8fafc",
        cornerRadius: 0,
        fontFamily: '"JetBrains Mono", ui-monospace, monospace',
        fontWeight: "800",
        fontSize: 19,
        stepCount: 16,
        pixelBorderWidth: 4,
        showPixelCursor: true,
        showScanlines: true,
        showPixelParticles: true,
        glitchOffset: 4,
        clickTiming: 0.44,
        entranceDuration: 0.5,
        holdDuration: 2.5,
        exitDuration: 0.5
      }
    }),
    // ── Preset 13 — Neon Gaming CTA (4s / 120f) ───────────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-neon-gaming-cta",
      name: "Neon Gaming CTA",
      subcategory: "Engagement",
      tags: ["neon", "gaming", "cyberpunk", "glow", "cta", "esports"],
      description: "High-energy neon gaming CTA with pulsing glow, perimeter light streak, optional glitch pulses, and seeded particles.",
      durationFrames: 120,
      fields: [
        { key: "ctaText", label: "Main CTA Text", section: "content", groupLabel: "Content", type: "text" },
        { key: "subText", label: "Sub Label", section: "content", groupLabel: "Content", type: "text" },
        {
          key: "ctaIcon",
          label: "Badge Icon",
          section: "content",
          groupLabel: "Content",
          type: "select",
          options: [
            { label: "Gamepad", value: "gamepad" },
            { label: "Lightning Bolt", value: "bolt" },
            { label: "YouTube Play", value: "youtube" },
            { label: "Bell", value: "bell" },
            { label: "Star", value: "star" }
          ]
        },
        { key: "primaryNeonColor", label: "Primary Neon", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "secondaryNeonColor", label: "Secondary Neon", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "glowRadius", label: "Glow Radius", section: "appearance", groupLabel: "Effects", type: "slider", min: 4, max: 36, step: 2, unit: "px" },
        { key: "pulseFrequency", label: "Pulse Speed", section: "animation", groupLabel: "Effects", type: "slider", min: 0.5, max: 4, step: 0.25 },
        { key: "showLightStreak", label: "Light Streak Sweep", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "glitchEnabled", label: "Micro Glitch", section: "animation", groupLabel: "Effects", type: "boolean" },
        { key: "showParticles", label: "Energy Particles", section: "appearance", groupLabel: "Effects", type: "boolean" }
      ],
      defaults: {
        ctaText: "SMASH SUBSCRIBE",
        subText: "LIVE STREAMS EVERY FRIDAY",
        ctaIcon: "gamepad",
        primaryNeonColor: "#00f5d4",
        secondaryNeonColor: "#ff2a85",
        accentColor: "#00f5d4",
        bgColor: "#090616",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#00f5d4",
        borderWidth: 2,
        cornerRadius: 14,
        glowRadius: 20,
        pulseFrequency: 2,
        showLightStreak: true,
        glitchEnabled: true,
        showParticles: true,
        fontFamily: '"Space Grotesk", Inter, system-ui, sans-serif',
        fontWeight: "800",
        fontSize: 20,
        entranceDuration: 0.55,
        holdDuration: 2.9,
        exitDuration: 0.55
      }
    }),
    // ── Preset 14 — Hand-Drawn Doodle CTA (4s / 120f) ─────────────────────────
    makeYouTubePreset(shared, {
      id: "yt-hand-drawn-cta",
      name: "Hand-Drawn Doodle CTA",
      subcategory: "Subscribe",
      tags: ["doodle", "hand-drawn", "sketch", "svg", "arrow", "underline"],
      description: "Organic hand-drawn SVG sketch CTA animating progressive path strokes (circle, underline, or curved arrow) with optional fill.",
      durationFrames: 120,
      fields: [
        {
          key: "ctaType",
          label: "CTA Type",
          section: "content",
          groupLabel: "Content",
          type: "select",
          options: [
            { label: "Subscribe", value: "subscribe" },
            { label: "Like", value: "like" },
            { label: "Comment", value: "comment" },
            { label: "Share", value: "share" },
            { label: "Custom", value: "custom" }
          ]
        },
        { key: "ctaText", label: "CTA Text", section: "content", groupLabel: "Content", type: "text" },
        {
          key: "doodleShape",
          label: "Doodle Stroke Style",
          section: "appearance",
          groupLabel: "Style & Colors",
          type: "select",
          options: [
            { label: "Sketch Circle", value: "circle" },
            { label: "Wavy Underline", value: "underline" },
            { label: "Curved Arrow", value: "arrow" }
          ]
        },
        { key: "strokeColor", label: "Ink Stroke Color", section: "appearance", groupLabel: "Style & Colors", type: "color" },
        { key: "strokeWidth", label: "Ink Thickness", section: "appearance", groupLabel: "Style & Colors", type: "slider", min: 2, max: 10, step: 0.5, unit: "px" },
        { key: "roughness", label: "Hand-Drawn Roughness", section: "appearance", groupLabel: "Effects", type: "slider", min: 0, max: 2, step: 0.1 },
        { key: "showFillFade", label: "Paper Pill Fill", section: "appearance", groupLabel: "Style & Colors", type: "boolean" },
        { key: "drawSpeed", label: "Stroke Draw Speed", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.5, max: 2.5, step: 0.1 },
        { key: "loopJitter", label: "Subtle Sketch Boil", section: "animation", groupLabel: "Effects", type: "boolean" }
      ],
      defaults: {
        ctaType: "subscribe",
        ctaText: "Subscribe!",
        doodleShape: "circle",
        strokeColor: "#ef4444",
        strokeWidth: 4.5,
        roughness: 1,
        showFillFade: true,
        drawSpeed: 1.1,
        loopJitter: true,
        accentColor: "#ef4444",
        bgColor: "#fffbeb",
        bgOpacity: 0.94,
        textColor: "#1c1917",
        fontFamily: '"Playfair Display", Georgia, serif',
        fontWeight: "700",
        fontSize: 26,
        entranceDuration: 0.65,
        holdDuration: 2.75,
        exitDuration: 0.6
      }
    }),
    // ── Preset 15 — Subscriber Milestone Celebration (5s / 150f) ──────────────
    makeYouTubePreset(shared, {
      id: "yt-milestone-celebration",
      name: "Subscriber Milestone Celebration",
      subcategory: "Milestones",
      tags: ["milestone", "10k", "100k", "1m", "counter", "confetti", "celebration"],
      description: "Celebratory milestone badge counting up smoothly to 10K, 100K, or 1M subscribers with deterministic confetti bursts.",
      durationFrames: 150,
      fields: [
        { key: "startNumber", label: "Start Count", section: "content", groupLabel: "Content", type: "number", min: 0, max: 1e8, step: 100 },
        { key: "targetNumber", label: "Milestone Target", section: "content", groupLabel: "Content", type: "number", min: 1, max: 1e8, step: 100 },
        {
          key: "numberFormat",
          label: "Number Format",
          section: "content",
          groupLabel: "Content",
          type: "select",
          options: [
            { label: "Formatted (100,000)", value: "comma" },
            { label: "Compact (100K / 1M)", value: "compact" },
            { label: "Plain (100000)", value: "plain" }
          ]
        },
        { key: "milestoneLabel", label: "Milestone Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "secondaryMessage", label: "Thank-You Message", section: "content", groupLabel: "Content", type: "text" },
        { key: "showTrophyBadge", label: "Star Crest Badge", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showConfetti", label: "Confetti Burst", section: "appearance", groupLabel: "Effects", type: "boolean" },
        { key: "confettiCount", label: "Confetti Density", section: "appearance", groupLabel: "Effects", type: "slider", min: 8, max: 60, step: 2, showWhen: { key: "showConfetti", equals: true } },
        { key: "confettiSpread", label: "Confetti Spread", section: "appearance", groupLabel: "Effects", type: "slider", min: 80, max: 320, step: 10, unit: "px", showWhen: { key: "showConfetti", equals: true } },
        { key: "confettiGravity", label: "Confetti Gravity", section: "animation", groupLabel: "Effects", type: "slider", min: 0, max: 180, step: 10, showWhen: { key: "showConfetti", equals: true } },
        { key: "counterDuration", label: "Count-Up Duration", section: "animation", groupLabel: "Interaction", type: "slider", min: 0.4, max: 3.5, step: 0.1, unit: "s" }
      ],
      defaults: {
        startNumber: 94e3,
        targetNumber: 1e5,
        numberFormat: "comma",
        milestoneLabel: "SUBSCRIBERS",
        secondaryMessage: "Thank you for 100K!",
        showTrophyBadge: true,
        showConfetti: true,
        confettiCount: 36,
        confettiSpread: 210,
        confettiGravity: 90,
        counterDuration: 1.8,
        alignment: "center",
        posY: 0,
        accentColor: "#facc15",
        bgColor: "#12101f",
        bgOpacity: 0.94,
        textColor: "#ffffff",
        borderColor: "#facc15",
        borderWidth: 2,
        cornerRadius: 22,
        fontSize: 42,
        fontWeight: "800",
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 16 — Watch Next Recommendation (5s / 150f) ─────────────────────
    makeYouTubePreset(shared, {
      id: "yt-watch-next",
      name: "Watch Next Recommendation",
      subcategory: "Video Recommendations",
      tags: ["watch next", "recommendation", "up next", "thumbnail", "card"],
      description: "Video recommendation card featuring a thumbnail preview, play badge, duration pill, Watch Next eyebrow, and video title.",
      durationFrames: 150,
      mediaSlots: [{ key: "thumbnailMedia", label: "Video Thumbnail", accept: "image" }],
      fields: [
        { key: "thumbnailMedia", label: "Video Thumbnail", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "eyebrowText", label: "Eyebrow Label", section: "content", groupLabel: "Content", type: "text" },
        { key: "videoTitle", label: "Video Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "channelOrMetaText", label: "Subtitle / Views", section: "content", groupLabel: "Content", type: "text" },
        { key: "durationBadge", label: "Duration Badge", section: "content", groupLabel: "Content", type: "text" },
        { key: "showPlayBadge", label: "Center Play Badge", section: "content", groupLabel: "Content", type: "boolean" },
        {
          key: "cardLayout",
          label: "Card Orientation",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Horizontal", value: "horizontal" },
            { label: "Vertical", value: "vertical" }
          ]
        },
        { key: "thumbnailZoom", label: "Thumbnail Ken Burns Zoom", section: "animation", groupLabel: "Effects", type: "slider", min: 1, max: 1.25, step: 0.01, unit: "\xD7" }
      ],
      defaults: {
        thumbnailMedia: "",
        eyebrowText: "WATCH NEXT",
        videoTitle: "5 Editing Secrets That Double Watch Time",
        channelOrMetaText: "Recommended for you \xB7 128K views",
        durationBadge: "12:48",
        showPlayBadge: true,
        cardLayout: "horizontal",
        thumbnailZoom: 1.08,
        alignment: "bottom-right",
        posX: -4,
        posY: -6,
        accentColor: "#ff0033",
        bgColor: "#121218",
        bgOpacity: 0.94,
        textColor: "#ffffff",
        borderColor: "#3f3f4a",
        borderWidth: 1,
        cornerRadius: 16,
        fontSize: 16,
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 17 — Animated YouTube End Screen (10s / 300f) ──────────────────
    makeYouTubePreset(shared, {
      id: "yt-end-screen",
      name: "Animated YouTube End Screen",
      subcategory: "End Screens",
      tags: ["end screen", "outro", "subscribe", "video placeholder", "youtube"],
      description: "Full 10-second animated end screen composition with configurable video card slots, channel subscribe bubble, and safe-zone visual guides.",
      durationFrames: 300,
      mediaSlots: [
        { key: "avatarMedia", label: "Channel Avatar", accept: "image" },
        { key: "video1Media", label: "Video Slot 1 Thumbnail", accept: "image" },
        { key: "video2Media", label: "Video Slot 2 Thumbnail", accept: "image" },
        { key: "backgroundMedia", label: "Optional Outro Backdrop", accept: "image" }
      ],
      fields: [
        {
          key: "endScreenLayout",
          label: "Layout Variation",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Two Videos + Subscribe", value: "two-videos" },
            { label: "Single Video + Subscribe", value: "single-video" },
            { label: "Video Focus + Subscribe Pill", value: "video-subscribe" },
            { label: "Minimal Outro", value: "minimal-outro" },
            { label: "Branded Outro", value: "branded-outro" }
          ]
        },
        { key: "headingText", label: "Outro Headline", section: "content", groupLabel: "Content", type: "text" },
        { key: "subheadingText", label: "Outro Subtitle", section: "content", groupLabel: "Content", type: "text" },
        { key: "channelName", label: "Channel Name", section: "content", groupLabel: "Content", type: "text" },
        { key: "subscribeText", label: "Subscribe CTA", section: "content", groupLabel: "Content", type: "text" },
        { key: "socialHandle", label: "Social Handle", section: "content", groupLabel: "Content", type: "text" },
        { key: "video1Title", label: "Video 1 Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "video2Title", label: "Video 2 Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "avatarMedia", label: "Channel Avatar", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "video1Media", label: "Video 1 Thumbnail", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "video2Media", label: "Video 2 Thumbnail", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "backgroundMedia", label: "Background Image", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "video1X", label: "Video 1 X (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 15, max: 85, step: 1, unit: "%" },
        { key: "video1Y", label: "Video 1 Y (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 25, max: 82, step: 1, unit: "%" },
        { key: "video2X", label: "Video 2 X (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 15, max: 85, step: 1, unit: "%" },
        { key: "video2Y", label: "Video 2 Y (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 25, max: 82, step: 1, unit: "%" },
        { key: "channelX", label: "Channel Slot X (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 15, max: 85, step: 1, unit: "%" },
        { key: "channelY", label: "Channel Slot Y (%)", section: "transform", groupLabel: "Slot Positions", type: "slider", min: 20, max: 85, step: 1, unit: "%" },
        { key: "showEndScreenGuides", label: "Show Alignment Guides (Editor Only)", section: "transform", groupLabel: "Advanced", type: "boolean" }
      ],
      defaults: {
        endScreenLayout: "two-videos",
        headingText: "Thanks for Watching!",
        subheadingText: "Keep exploring with these hand-picked videos",
        channelName: "Creator Studio",
        subscribeText: "Subscribe",
        socialHandle: "@creatorstudio",
        video1Title: "Previous Episode: Lighting Setup",
        video2Title: "Recommended: Full Gear Tour",
        avatarMedia: "",
        video1Media: "",
        video2Media: "",
        backgroundMedia: "",
        video1X: 28,
        video1Y: 56,
        video2X: 72,
        video2Y: 56,
        channelX: 50,
        channelY: 78,
        showEndScreenGuides: false,
        alignment: "center",
        posY: 0,
        accentColor: "#ff0033",
        bgColor: "#0c0c14",
        bgOpacity: 0.84,
        textColor: "#ffffff",
        borderColor: "#ffffff",
        borderWidth: 1,
        cornerRadius: 16,
        fontSize: 22,
        entranceDuration: 0.8,
        holdDuration: 8.4,
        exitDuration: 0.8
      }
    }),
    // ── Preset 18 — Chapter Title and Section Intro (3s / 90f) ────────────────
    makeYouTubePreset(shared, {
      id: "yt-chapter-section-intro",
      name: "Chapter Title & Section Intro",
      subcategory: "Lower Thirds",
      tags: ["chapter", "section", "intro", "title", "editorial", "minimal", "cinematic"],
      description: "Section intro overlay with optional chapter number badge, accent line, subtitle, and directional mask reveal.",
      durationFrames: 90,
      fields: [
        {
          key: "introStyle",
          label: "Composition Style",
          section: "appearance",
          groupLabel: "Style Variation",
          type: "select",
          options: [
            { label: "Editorial", value: "editorial" },
            { label: "Minimal", value: "minimal" },
            { label: "Bold", value: "bold" },
            { label: "Cinematic", value: "cinematic" }
          ]
        },
        { key: "showChapterNumber", label: "Show Chapter Number", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "chapterNumber", label: "Chapter Number / Label", section: "content", groupLabel: "Content", type: "text", showWhen: { key: "showChapterNumber", equals: true } },
        { key: "titleText", label: "Section Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "subtitleText", label: "Subtitle", section: "content", groupLabel: "Content", type: "text" },
        { key: "showAccentLine", label: "Decorative Accent Line", section: "appearance", groupLabel: "Style & Colors", type: "boolean" },
        { key: "lineLengthPct", label: "Accent Line Width", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 20, max: 100, step: 2, unit: "%", showWhen: { key: "showAccentLine", equals: true } },
        {
          key: "maskDirection",
          label: "Mask Reveal Direction",
          section: "animation",
          groupLabel: "Lifecycle & Easing",
          type: "select",
          options: [
            { label: "Bottom Up", value: "up" },
            { label: "Left to Right", value: "left" },
            { label: "Right to Left", value: "right" },
            { label: "Top Down", value: "down" }
          ]
        }
      ],
      defaults: {
        introStyle: "editorial",
        showChapterNumber: true,
        chapterNumber: "CHAPTER 02",
        titleText: "Designing High-Retention Hooks",
        subtitleText: "How the first 15 seconds shape viewer retention",
        showAccentLine: true,
        lineLengthPct: 68,
        maskDirection: "left",
        alignment: "bottom-left",
        posX: 5,
        posY: -8,
        accentColor: "#ff0033",
        bgColor: "#0e0e14",
        bgOpacity: 0.78,
        textColor: "#ffffff",
        borderColor: "#ffffff",
        borderWidth: 1,
        cornerRadius: 12,
        fontSize: 28,
        entranceDuration: 0.6,
        holdDuration: 1.85,
        exitDuration: 0.55
      }
    }),
    // ── Preset 19 — Creator Name and Title Lower Third (5s / 150f) ────────────
    makeYouTubePreset(shared, {
      id: "yt-creator-lower-third",
      name: "Creator Name & Title Lower Third",
      subcategory: "Lower Thirds",
      tags: ["lower third", "name", "title", "broadcast", "creator", "logo"],
      description: "Broadcast-quality creator lower third with accent bar, optional circular avatar, optional brand logo, name, role, and description.",
      durationFrames: 150,
      mediaSlots: [
        { key: "avatarMedia", label: "Creator Avatar", accept: "image" },
        { key: "logoMedia", label: "Optional Brand Logo", accept: "image" }
      ],
      fields: [
        { key: "displayName", label: "Display Name", section: "content", groupLabel: "Content", type: "text" },
        { key: "jobTitle", label: "Role / Job Title", section: "content", groupLabel: "Content", type: "text" },
        { key: "descriptionText", label: "Optional Description", section: "content", groupLabel: "Content", type: "text" },
        { key: "showDescription", label: "Show Description", section: "content", groupLabel: "Content", type: "boolean" },
        { key: "showAvatar", label: "Show Avatar", section: "content", groupLabel: "Media", type: "boolean" },
        { key: "avatarMedia", label: "Creator Avatar", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image", showWhen: { key: "showAvatar", equals: true } },
        { key: "showLogo", label: "Show Brand Logo", section: "content", groupLabel: "Media", type: "boolean" },
        { key: "logoMedia", label: "Brand Logo", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image", showWhen: { key: "showLogo", equals: true } },
        { key: "showAccentBar", label: "Vertical Accent Bar", section: "appearance", groupLabel: "Style & Colors", type: "boolean" },
        { key: "accentBarWidth", label: "Accent Bar Width", section: "transform", groupLabel: "Layout & Dimensions", type: "slider", min: 3, max: 14, step: 1, unit: "px", showWhen: { key: "showAccentBar", equals: true } }
      ],
      defaults: {
        displayName: "Jordan Vance",
        jobTitle: "Lead Filmmaker & Colorist",
        descriptionText: "Host of Frame by Frame Weekly",
        showDescription: true,
        showAvatar: true,
        avatarMedia: "",
        showLogo: false,
        logoMedia: "",
        showAccentBar: true,
        accentBarWidth: 6,
        alignment: "bottom-left",
        posX: 4,
        posY: -6,
        accentColor: "#ff0033",
        bgColor: "#101016",
        bgOpacity: 0.92,
        textColor: "#ffffff",
        borderColor: "#2e2e3a",
        borderWidth: 1,
        cornerRadius: 14,
        fontSize: 22,
        entryStyle: "slide",
        direction: "right",
        entranceDuration: 0.65,
        holdDuration: 3.7,
        exitDuration: 0.65
      }
    }),
    // ── Preset 20 — Animated Sponsor Callout (6s / 180f) ──────────────────────
    makeYouTubePreset(shared, {
      id: "yt-sponsor-callout",
      name: "Animated Sponsor Callout",
      subcategory: "Sponsorships",
      tags: ["sponsor", "promo", "discount", "code", "ad", "brand"],
      description: "Dedicated sponsor promotion overlay featuring brand logo, sponsor name, offer text, discount code pill, website URL, and CTA.",
      durationFrames: 180,
      mediaSlots: [{ key: "sponsorLogo", label: "Sponsor Brand Logo", accept: "image" }],
      fields: [
        {
          key: "sponsorLayout",
          label: "Sponsor Layout",
          section: "transform",
          groupLabel: "Layout & Dimensions",
          type: "select",
          options: [
            { label: "Banner Card", value: "banner" },
            { label: "Floating Card", value: "floating-card" },
            { label: "Compact Lower Third", value: "lower-third" }
          ]
        },
        { key: "sponsorLogo", label: "Sponsor Logo", section: "content", groupLabel: "Media", type: "media", mediaAccept: "image" },
        { key: "sponsorName", label: "Sponsor Name", section: "content", groupLabel: "Content", type: "text" },
        { key: "promoMessage", label: "Promotional Message", section: "content", groupLabel: "Content", type: "text" },
        { key: "discountCode", label: "Discount / Promo Code", section: "content", groupLabel: "Content", type: "text" },
        { key: "websiteUrl", label: "Website URL", section: "content", groupLabel: "Content", type: "text" },
        { key: "ctaLabel", label: "CTA Label", section: "content", groupLabel: "Content", type: "text" },
        {
          key: "codeStyle",
          label: "Promo Code Style",
          section: "appearance",
          groupLabel: "Style & Colors",
          type: "select",
          options: [
            { label: "Dashed Ticket", value: "dashed" },
            { label: "Solid Badge", value: "solid" },
            { label: "Gradient Pill", value: "gradient" }
          ]
        },
        { key: "showShimmer", label: "Code Shimmer Highlight", section: "appearance", groupLabel: "Effects", type: "boolean" }
      ],
      defaults: {
        sponsorLayout: "floating-card",
        sponsorLogo: "",
        sponsorName: "NovaSound Studio",
        promoMessage: "Get 25% off your first year with code:",
        discountCode: "CREATOR25",
        websiteUrl: "novasound.example.com/creator",
        ctaLabel: "Link in description",
        codeStyle: "dashed",
        showShimmer: true,
        alignment: "bottom-left",
        posX: 4,
        posY: -6,
        accentColor: "#10b981",
        bgColor: "#0e1318",
        bgOpacity: 0.94,
        textColor: "#f8fafc",
        borderColor: "#10b981",
        borderWidth: 1.5,
        cornerRadius: 16,
        fontSize: 18,
        entranceDuration: 0.65,
        holdDuration: 4.7,
        exitDuration: 0.65
      }
    })
  ];
}

// src/presets/definitions.ts
function buildTransformFields(overrides) {
  return [
    {
      key: "posX",
      label: "Position X",
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: -50,
      max: 50,
      step: 0.5,
      unit: "%",
      ...overrides?.posX ? {} : {}
    },
    {
      key: "posY",
      label: "Position Y",
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: -50,
      max: 50,
      step: 0.5,
      unit: "%"
    },
    {
      key: "widthPct",
      label: "Width",
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: 20,
      max: 100,
      step: 1,
      unit: "%"
    },
    {
      key: "heightPct",
      label: "Height",
      section: "transform",
      displaySection: "layout",
      type: "slider",
      min: 10,
      max: 100,
      step: 1,
      unit: "%"
    },
    {
      key: "scale",
      label: "Scale",
      section: "transform",
      displaySection: "transform",
      type: "slider",
      min: 0.4,
      max: 2,
      step: 0.02,
      unit: "\xD7"
    },
    {
      key: "rotation",
      label: "Rotation",
      section: "transform",
      displaySection: "transform",
      type: "slider",
      min: -180,
      max: 180,
      step: 1,
      unit: "\xB0"
    },
    {
      key: "anchorPoint",
      label: "Anchor Point",
      section: "transform",
      displaySection: "layout",
      type: "select",
      options: DEFAULT_ANCHOR_OPTIONS
    },
    {
      key: "alignment",
      label: "Alignment",
      section: "transform",
      displaySection: "layout",
      type: "select",
      options: DEFAULT_ALIGN_PRESET_OPTIONS
    },
    {
      key: "opacity",
      label: "Opacity",
      section: "transform",
      displaySection: "transform",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.02
    }
  ];
}
var COMMON_TRANSFORM_DEFAULTS = {
  posX: 0,
  posY: 0,
  widthPct: 86,
  heightPct: 70,
  scale: 1,
  rotation: 0,
  anchorPoint: "center",
  alignment: "center",
  opacity: 1
};
function buildAppearanceFields() {
  return [
    { key: "accentColor", label: "Fill / Accent Color", section: "appearance", brandKey: "accentColor", type: "color" },
    {
      key: "gradient",
      label: "Gradient Overlay",
      section: "appearance",
      displaySection: "advanced",
      type: "gradient",
      placeholder: "linear-gradient(135deg, #4a4e8f 0%, #8f6ad6 100%)"
    },
    { key: "bgColor", label: "Background Color", section: "appearance", brandKey: "primaryColor", type: "color" },
    {
      key: "bgOpacity",
      label: "Background Opacity",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.02
    },
    {
      key: "borderWidth",
      label: "Border Width",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 12,
      step: 1,
      unit: "px"
    },
    {
      key: "borderColor",
      label: "Border Color",
      section: "appearance",
      brandKey: "secondaryColor",
      type: "color",
      showWhen: { key: "borderWidth", greaterThan: 0 }
    },
    {
      key: "cornerRadius",
      label: "Corner Radius",
      section: "appearance",
      brandKey: "cornerRadius",
      type: "slider",
      min: 0,
      max: 48,
      step: 1,
      unit: "px"
    },
    {
      key: "shadowStrength",
      label: "Shadow Intensity",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.05
    },
    {
      key: "backdropBlur",
      label: "Blur",
      section: "appearance",
      type: "slider",
      min: 0,
      max: 24,
      step: 1,
      unit: "px"
    },
    {
      key: "blendMode",
      label: "Blend Mode",
      section: "appearance",
      displaySection: "advanced",
      type: "select",
      options: DEFAULT_BLEND_MODE_OPTIONS
    }
  ];
}
var COMMON_APPEARANCE_DEFAULTS = {
  accentColor: "#4a4e8f",
  gradient: "linear-gradient(135deg, #4a4e8f 0%, #7d67b8 100%)",
  bgColor: "#1b1228",
  bgOpacity: 0.88,
  borderColor: "#a490c2",
  borderWidth: 1,
  cornerRadius: 16,
  shadowStrength: 0.55,
  backdropBlur: 10,
  blendMode: "normal"
};
function buildTypographyFields() {
  return [
    {
      key: "fontFamily",
      label: "Font Family",
      section: "typography",
      brandKey: "headingFont",
      type: "select",
      options: DEFAULT_FONT_FAMILY_OPTIONS
    },
    {
      key: "fontWeight",
      label: "Font Weight",
      section: "typography",
      type: "select",
      options: DEFAULT_FONT_WEIGHT_OPTIONS
    },
    {
      key: "fontSize",
      label: "Font Size",
      section: "typography",
      type: "slider",
      min: 14,
      max: 120,
      step: 1,
      unit: "px"
    },
    {
      key: "lineHeight",
      label: "Line Height",
      section: "typography",
      type: "slider",
      min: 0.85,
      max: 2,
      step: 0.05
    },
    {
      key: "letterSpacing",
      label: "Letter Spacing",
      section: "typography",
      type: "slider",
      min: -4,
      max: 16,
      step: 0.25,
      unit: "px"
    },
    {
      key: "textAlign",
      label: "Text Alignment",
      section: "typography",
      type: "align"
    },
    {
      key: "textTransform",
      label: "Text Transform",
      section: "typography",
      type: "select",
      options: [
        { label: "None", value: "none" },
        { label: "UPPERCASE", value: "uppercase" },
        { label: "lowercase", value: "lowercase" },
        { label: "Capitalize", value: "capitalize" }
      ]
    },
    { key: "textColor", label: "Text Color", section: "typography", type: "color" },
    {
      key: "textStrokeWidth",
      label: "Stroke Width",
      section: "typography",
      displaySection: "advanced",
      type: "slider",
      min: 0,
      max: 6,
      step: 0.25,
      unit: "px"
    },
    {
      key: "textStrokeColor",
      label: "Stroke Color",
      section: "typography",
      displaySection: "advanced",
      type: "color",
      showWhen: { key: "textStrokeWidth", greaterThan: 0 }
    }
  ];
}
var COMMON_TYPOGRAPHY_DEFAULTS = {
  fontFamily: "Inter, system-ui, -apple-system, sans-serif",
  fontWeight: "700",
  fontSize: 42,
  lineHeight: 1.15,
  letterSpacing: -0.5,
  textAlign: "left",
  textTransform: "none",
  textColor: "#f4f2ff",
  textStrokeColor: "#1b1228",
  textStrokeWidth: 0
};
function buildAnimationFields() {
  return [
    {
      key: "totalDuration",
      label: "Total Duration",
      section: "animation",
      type: "number",
      min: 0.3,
      max: 30,
      step: 0.1,
      unit: "s",
      description: "Clip duration synced to the timeline"
    },
    {
      key: "entranceDuration",
      label: "Entrance Duration",
      section: "animation",
      type: "slider",
      min: 0.1,
      max: 3,
      step: 0.05,
      unit: "s"
    },
    {
      key: "holdDuration",
      label: "Hold Duration",
      section: "animation",
      type: "slider",
      min: 0,
      max: 10,
      step: 0.1,
      unit: "s"
    },
    {
      key: "exitDuration",
      label: "Exit Duration",
      section: "animation",
      type: "slider",
      min: 0,
      max: 3,
      step: 0.05,
      unit: "s"
    },
    {
      key: "delay",
      label: "Delay",
      section: "animation",
      displaySection: "animation",
      type: "slider",
      min: 0,
      max: 3,
      step: 0.05,
      unit: "s"
    },
    {
      key: "stagger",
      label: "Stagger",
      section: "animation",
      displaySection: "animation",
      type: "slider",
      min: 0,
      max: 0.6,
      step: 0.02,
      unit: "s"
    },
    {
      key: "durationBehavior",
      label: "Duration Scaling",
      section: "animation",
      displaySection: "advanced",
      type: "select",
      options: [
        { label: "Preserve Intro / Exit Durations", value: "preserve-phases" },
        { label: "Stretch Phases Proportionally", value: "stretch" }
      ],
      description: "Controls whether resizing the clip preserves intro/exit speeds or stretches proportionally."
    },
    {
      key: "direction",
      label: "Direction",
      section: "animation",
      type: "select",
      options: DEFAULT_DIRECTION_OPTIONS
    },
    {
      key: "travelDistance",
      label: "Travel Distance",
      section: "animation",
      brandKey: "motionIntensity",
      type: "slider",
      min: 0,
      max: 240,
      step: 4,
      unit: "px"
    },
    {
      key: "easing",
      label: "Easing Curve",
      section: "animation",
      brandKey: "defaultEasing",
      type: "select",
      options: DEFAULT_EASING_OPTIONS
    },
    {
      key: "bezierCurve",
      label: "Custom Cubic B\xE9zier",
      section: "animation",
      type: "bezier",
      showWhen: { key: "easing", equals: "cubicBezier" }
    },
    {
      key: "overshoot",
      label: "Bounce / Overshoot",
      section: "animation",
      type: "slider",
      min: 0,
      max: 1,
      step: 0.05
    },
    {
      key: "loopMode",
      label: "Loop Mode",
      section: "animation",
      displaySection: "advanced",
      type: "select",
      options: DEFAULT_LOOP_OPTIONS
    },
    {
      key: "reverse",
      label: "Reverse Animation",
      section: "animation",
      displaySection: "advanced",
      type: "boolean"
    }
  ];
}
var COMMON_ANIMATION_DEFAULTS = {
  totalDuration: 3,
  entranceDuration: 0.65,
  holdDuration: 1.8,
  exitDuration: 0.55,
  delay: 0,
  stagger: 0.08,
  durationBehavior: "preserve-phases",
  direction: "up",
  travelDistance: 48,
  easing: "easeOutCubic",
  bezierCurve: [0.22, 1, 0.36, 1],
  overshoot: 0.28,
  loopMode: "none",
  reverse: false
};
var BUILT_IN_MOTION_PRESETS = [
  // ── 1. Before & After (6 Presets) ──────────────────────────────────────────
  ...createBeforeAfterPresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 2. Animated Callouts (8 Presets) ───────────────────────────────────────
  ...createCalloutPresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 3. Quote Animation (6 Presets) ─────────────────────────────────────────
  ...createQuotePresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 4. Kinetic Typography (8 Presets) ──────────────────────────────────────
  ...createKineticPresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 5. Custom Transitions (8 Presets) ──────────────────────────────────────
  ...createTransitionPresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 6. Chapter Titles (6 Presets) ──────────────────────────────────────────
  ...createChapterPresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  }),
  // ── 7. YouTube Motion Graphics (20 Presets) ────────────────────────────────
  ...createYouTubePresets({
    buildTransformFields,
    commonTransformDefaults: COMMON_TRANSFORM_DEFAULTS,
    buildAppearanceFields,
    commonAppearanceDefaults: COMMON_APPEARANCE_DEFAULTS,
    buildTypographyFields,
    commonTypographyDefaults: COMMON_TYPOGRAPHY_DEFAULTS,
    buildAnimationFields,
    commonAnimationDefaults: COMMON_ANIMATION_DEFAULTS
  })
];

// src/presets/registry.ts
function cloneParams(params) {
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) {
      out[k] = [...v];
    } else if (v && typeof v === "object") {
      out[k] = { ...v };
    } else {
      out[k] = v;
    }
  }
  return out;
}
function instantiateUserPreset(serialized) {
  const base = BUILT_IN_MOTION_PRESETS.find((p) => p.id === serialized.sourcePresetId);
  if (!base) return null;
  return {
    ...base,
    id: serialized.id,
    name: serialized.name,
    category: serialized.category || base.category,
    subcategory: serialized.subcategory ?? base.subcategory,
    tags: serialized.tags ?? base.tags,
    description: serialized.description || `Custom preset based on ${base.name}`,
    schemaVersion: serialized.schemaVersion || base.schemaVersion,
    defaultDurationInFrames: Math.max(1, serialized.defaultDurationInFrames || base.defaultDurationInFrames),
    defaultValues: mergePresetDefaults(base, serialized.defaultValues),
    isUserPreset: true,
    sourcePresetId: base.id,
    thumbnailDataUrl: serialized.thumbnailDataUrl,
    createdAt: serialized.createdAt
  };
}
function getPresetById(presetId, userPresets = []) {
  if (!presetId) return null;
  const builtIn = BUILT_IN_MOTION_PRESETS.find((p) => p.id === presetId);
  if (builtIn) return builtIn;
  const userMatch = userPresets.find((p) => p.id === presetId);
  return userMatch ? instantiateUserPreset(userMatch) : null;
}
function mergePresetDefaults(definition, customParams) {
  const merged = cloneParams(definition.defaultValues);
  if (!customParams) return merged;
  for (const [k, v] of Object.entries(customParams)) {
    if (v === void 0) continue;
    if (Array.isArray(v)) {
      merged[k] = [...v];
    } else if (v && typeof v === "object") {
      merged[k] = { ...v };
    } else {
      merged[k] = v;
    }
  }
  return merged;
}
var importedPresetItemSchema = z6.object({
  id: z6.string().min(1).optional(),
  name: z6.string().trim().min(1).max(120),
  category: z6.enum(PRESET_CATEGORIES).optional(),
  subcategory: z6.string().optional(),
  tags: z6.array(z6.string()).optional(),
  description: z6.string().max(400).optional(),
  sourcePresetId: z6.string().min(1),
  schemaVersion: z6.number().int().min(1).optional(),
  defaultDurationInFrames: z6.number().int().min(1).max(18e3).optional(),
  defaultValues: z6.record(z6.string(), z6.unknown()).default({}),
  thumbnailDataUrl: z6.string().refine(
    (v) => v.startsWith("data:image/"),
    "Thumbnail must be a valid image data URL."
  ).optional(),
  createdAt: z6.string().optional()
});
var importedPresetEnvelopeSchema = z6.union([
  z6.object({
    type: z6.literal("autovideo-motion-presets").optional(),
    version: z6.number().optional(),
    presets: z6.array(importedPresetItemSchema).min(1)
  }),
  z6.array(importedPresetItemSchema).min(1),
  importedPresetItemSchema
]);

// src/utils/validation.ts
function computeCompositionDurationInFrames(settings, tracks) {
  const explicitDuration = Number.isFinite(settings.durationInFrames) && settings.durationInFrames >= 1 ? Math.trunc(settings.durationInFrames) : 1;
  if (settings.durationPolicy !== "fit-content") {
    return explicitDuration;
  }
  let maxContentEnd = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (Number.isInteger(clip.startFrame) && Number.isInteger(clip.endFrame) && clip.startFrame >= 0 && clip.endFrame > clip.startFrame) {
        maxContentEnd = Math.max(maxContentEnd, clip.endFrame);
      }
    }
  }
  return maxContentEnd > 0 ? maxContentEnd : explicitDuration;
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
var cachedBundleFingerprint = null;
var BUNDLE_WATCH_PATHS = [
  "src/remotion",
  "src/presets",
  "src/motions",
  "src/services/motionRegistry.ts",
  "src/utils/validation.ts",
  "src/types"
];
function computeBundleFingerprint() {
  const hash = crypto3.createHash("sha1");
  const visit = (absPath) => {
    let stat;
    try {
      stat = fs7.statSync(absPath);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      const entries = fs7.readdirSync(absPath).sort();
      for (const entry of entries) {
        visit(path6.join(absPath, entry));
      }
      return;
    }
    hash.update(absPath);
    hash.update(":");
    hash.update(String(stat.size));
    hash.update(":");
    hash.update(String(Math.trunc(stat.mtimeMs)));
    hash.update("\n");
  };
  for (const rel of BUNDLE_WATCH_PATHS) {
    visit(path6.resolve(WORKSPACE_ROOT_DIR, rel));
  }
  return hash.digest("hex");
}
function isValidSerializedUserPreset(item) {
  if (!item || typeof item !== "object") return false;
  const candidate = item;
  return typeof candidate.id === "string" && candidate.id.length > 0 && typeof candidate.name === "string" && typeof candidate.sourcePresetId === "string" && candidate.sourcePresetId.length > 0 && typeof candidate.defaultValues === "object" && candidate.defaultValues !== null;
}
function mergeUserPresets(primary, fallback) {
  const merged = [];
  const seen = /* @__PURE__ */ new Set();
  for (const list of [primary, fallback]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isValidSerializedUserPreset(item)) continue;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
async function getBundleLocation() {
  const nextFingerprint = computeBundleFingerprint();
  if (!cachedServeUrlPromise || cachedBundleFingerprint !== nextFingerprint) {
    cachedBundleFingerprint = nextFingerprint;
    cachedServeUrlPromise = bundle({
      entryPoint: REMOTION_ENTRY_POINT,
      onProgress: () => void 0
    }).catch((err) => {
      cachedServeUrlPromise = null;
      cachedBundleFingerprint = null;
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
      resolvedUserPresets: [],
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
  const diskProject = await readProject(input.projectId).catch(() => null);
  const resolvedUserPresets = mergeUserPresets(
    input.userPresets,
    diskProject?.project.userPresets
  );
  const invalidCustomMap = new Map(
    customScan.invalidFolders.map((item) => [item.folder, item.reason])
  );
  const issues = [...report.allIssues];
  for (const track of input.tracks) {
    for (const clip of track.clips) {
      if (clip.kind !== "motion") continue;
      if (clip.presetId) {
        const presetDef = getPresetById(clip.presetId, resolvedUserPresets);
        if (!presetDef) {
          const message = `Motion preset "${clip.presetId}" on ${track.name} could not be resolved (missing built-in or saved user preset).`;
          errors.push(message);
          issues.push({
            id: `${clip.id}-missing-preset`,
            severity: "error",
            code: "MISSING_MOTION",
            message,
            trackId: track.id,
            clipId: clip.id
          });
        }
      } else if (invalidCustomMap.has(clip.motionId)) {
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
    resolvedUserPresets,
    issues,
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
          userPresets: validation.resolvedUserPresets,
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
          onBrowserLog: (log) => {
            if (log.type === "error" || log.type === "warning") {
              console.warn(`[Remotion render:${log.type}] ${log.text}`);
            }
          },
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
