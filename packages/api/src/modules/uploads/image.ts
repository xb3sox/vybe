/**
 * Image intake: the bytes decide the type (never the client's MIME), the
 * pixel count is capped before decoding, and every accepted photo is
 * re-encoded — which drops EXIF, GPS, ICC comments and any trailing payload.
 */
import sharp from "sharp";

import { HttpStatusCode } from "@workspace/shared/constants";
import { HttpException } from "@workspace/shared/utils";

import { MAX_UPLOAD_BYTES } from "./limits";

export { MAX_UPLOAD_BYTES };

/** Longest edge we keep. `next/image` makes the smaller variants. */
export const MAX_EDGE_PX = 2000;
/** Decoding guard (about a 50 MP phone photo). */
export const MAX_INPUT_PIXELS = 50_000_000;
export const OUTPUT_CONTENT_TYPE = "image/webp";

export const SniffedType = {
  JPEG: "image/jpeg",
  PNG: "image/png",
  WEBP: "image/webp",
} as const;
export type SniffedType = (typeof SniffedType)[keyof typeof SniffedType];

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  bytes.every((byte, index) => buffer[offset + index] === byte);

/** Magic-byte sniff. Anything that is not a real JPEG, PNG or WebP is null. */
export const sniffImageType = (buffer: Buffer): SniffedType | null => {
  if (buffer.length < 12) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return SniffedType.JPEG;
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return SniffedType.PNG;
  }
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return SniffedType.WEBP;
  }
  return null;
};

export type UploadErrorKey =
  | "uploadMissing"
  | "uploadTooLarge"
  | "uploadType"
  | "uploadUnreadable"
  | "uploadNotFound"
  | "uploadLimit";

export const uploadError = (key: UploadErrorKey, status: HttpStatusCode) =>
  new HttpException(status, { code: `host:error.${key}` });

export interface ProcessedImage {
  body: Buffer;
  contentType: typeof OUTPUT_CONTENT_TYPE;
  width: number;
  height: number;
}

/** Validates and re-encodes one photo. Throws translated 4xx errors. */
export const processImage = async (input: Buffer): Promise<ProcessedImage> => {
  if (input.byteLength === 0) {
    throw uploadError("uploadMissing", HttpStatusCode.BAD_REQUEST);
  }
  if (input.byteLength > MAX_UPLOAD_BYTES) {
    throw uploadError("uploadTooLarge", HttpStatusCode.PAYLOAD_TOO_LARGE);
  }
  if (!sniffImageType(input)) {
    throw uploadError("uploadType", HttpStatusCode.UNSUPPORTED_MEDIA_TYPE);
  }

  try {
    const { data, info } = await sharp(input, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
      /* First frame only: no animated payloads. */
      pages: 1,
    })
      /* Bake the EXIF orientation into the pixels; metadata is not carried over. */
      .rotate()
      .resize({
        width: MAX_EDGE_PX,
        height: MAX_EDGE_PX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return {
      body: data,
      contentType: OUTPUT_CONTENT_TYPE,
      width: info.width,
      height: info.height,
    };
  } catch {
    /* Truncated, corrupt, or a decompression bomb. */
    throw uploadError("uploadUnreadable", HttpStatusCode.UNPROCESSABLE_ENTITY);
  }
};
