import { calculatorToolDefinition } from './calculatorTool.js';
import { dateTimeToolDefinition } from './dateTimeTool.js';
import {
  createTaskToolDefinition,
  deleteTaskToolDefinition,
  listTasksToolDefinition,
  updateTaskToolDefinition,
} from './taskTool.js';
import { weatherToolDefinition } from './weatherTool.js';
import { webSearchToolDefinition } from './webSearchTool.js';
import { PHASE5_SYSTEM_TOOLS } from './systemTools.js';
import { PHASE6_PROACTIVE_TOOLS } from './proactiveTools.js';
import { PHASE7ED_MULTIMODAL_TOOLS } from './multimodalTools.js';

const REGISTERED_TOOLS = [
  dateTimeToolDefinition,
  calculatorToolDefinition,
  weatherToolDefinition,
  webSearchToolDefinition,
  createTaskToolDefinition,
  listTasksToolDefinition,
  updateTaskToolDefinition,
  deleteTaskToolDefinition,
  ...PHASE5_SYSTEM_TOOLS,
  ...PHASE6_PROACTIVE_TOOLS,
  ...PHASE7ED_MULTIMODAL_TOOLS,
];

const TOOL_MAP = new Map(REGISTERED_TOOLS.map((tool) => [tool.name, tool]));

/**
 * Returns tool declarations formatted for @google/genai Interactions API (`FunctionT`).
 */
export function getGeminiFunctionDeclarations() {
  return REGISTERED_TOOLS.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }));
}

/**
 * Looks up an approved tool strictly from the static allowlist map.
 */
export function getApprovedTool(name) {
  if (typeof name !== 'string' || !TOOL_MAP.has(name)) {
    return null;
  }
  return TOOL_MAP.get(name);
}

/**
 * Validates tool call arguments against the tool's JSON Schema before execution.
 */
export function validateToolArgs(schema, rawArgs) {
  const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;

  if (typeof args !== 'object' || Array.isArray(args)) {
    return { valid: false, error: 'Tool arguments must be a JSON object.' };
  }

  const properties = schema?.properties || {};
  const required = Array.isArray(schema?.required) ? schema.required : [];

  for (const reqKey of required) {
    if (args[reqKey] === undefined || args[reqKey] === null || args[reqKey] === '') {
      return { valid: false, error: `Missing required argument "${reqKey}".` };
    }
  }

  const sanitized = {};

  for (const [key, value] of Object.entries(args)) {
    if (!Object.prototype.hasOwnProperty.call(properties, key)) {
      if (schema?.additionalProperties === false) {
        return { valid: false, error: `Unexpected argument "${key}".` };
      }
      continue;
    }

    if (value === undefined || value === null) continue;

    const propSchema = properties[key];
    if (propSchema.type === 'string') {
      if (typeof value !== 'string') {
        return { valid: false, error: `Argument "${key}" must be a string.` };
      }
      if (value.length > 50000) {
        return { valid: false, error: `Argument "${key}" exceeds maximum string length.` };
      }
      if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(value)) {
        return {
          valid: false,
          error: `Argument "${key}" must be one of: ${propSchema.enum.join(', ')}.`,
        };
      }
      sanitized[key] = value;
    } else if (propSchema.type === 'array') {
      if (!Array.isArray(value)) {
        return { valid: false, error: `Argument "${key}" must be an array.` };
      }
      if (value.length > 25) {
        return { valid: false, error: `Argument "${key}" exceeds maximum array length (25).` };
      }
      sanitized[key] = value;
    } else if (propSchema.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return { valid: false, error: `Argument "${key}" must be an integer.` };
      }
      sanitized[key] = value;
    } else if (propSchema.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { valid: false, error: `Argument "${key}" must be a finite number.` };
      }
      sanitized[key] = value;
    } else if (propSchema.type === 'boolean') {
      if (typeof value !== 'boolean') {
        return { valid: false, error: `Argument "${key}" must be a boolean.` };
      }
      sanitized[key] = value;
    }
  }

  return { valid: true, args: sanitized };
}
