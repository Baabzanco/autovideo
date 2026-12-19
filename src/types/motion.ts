import {z} from 'zod';

export const MOTION_CONFIG_FIELD_TYPES = [
  'text',
  'number',
  'color',
  'select',
  'boolean',
  'file',
] as const;

export type MotionConfigFieldType = (typeof MOTION_CONFIG_FIELD_TYPES)[number];

export interface MotionConfigOption {
  label: string;
  value: string;
}

export type MotionConfigValue = string | number | boolean;

export interface MotionConfigField {
  key: string;
  label: string;
  type: MotionConfigFieldType;
  default: MotionConfigValue;
  options?: Array<string | MotionConfigOption>;
  min?: number;
  max?: number;
  step?: number;
}

export interface MotionDefinition {
  id: string;
  name: string;
  description: string;
  category: string;
  defaultDurationInFrames: number;
  componentPath: string;
  configSchema: MotionConfigField[];
  assets?: string[];
  isBuiltIn?: boolean;
  hasAudio?: boolean;
  updatedAt?: string;
}

export const motionConfigFieldSchema = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1),
  type: z.enum(MOTION_CONFIG_FIELD_TYPES),
  default: z.union([z.string(), z.number(), z.boolean()]),
  options: z
    .array(
      z.union([
        z.string(),
        z.object({
          label: z.string(),
          value: z.string(),
        }),
      ]),
    )
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
});

export const motionConfigJsonSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Motion id must be 1-64 alphanumeric, dash, or underscore characters.'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  category: z.string().trim().min(1).max(40).default('Custom'),
  defaultDurationInFrames: z.number().int().min(1).max(18000).default(90),
  componentPath: z.string().trim().min(1).default('index.tsx'),
  configSchema: z.array(motionConfigFieldSchema).default([]),
  assets: z.array(z.string()).optional(),
  hasAudio: z.boolean().optional(),
});

export function getDefaultMotionProps(
  definition: Pick<MotionDefinition, 'configSchema'>,
): Record<string, MotionConfigValue> {
  const props: Record<string, MotionConfigValue> = {};
  for (const field of definition.configSchema) {
    props[field.key] = field.default;
  }
  return props;
}
