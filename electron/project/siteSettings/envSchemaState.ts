// astro.config's `env.schema` read as text, never run: for each variable, its type and whether it is for the server
// or the browser and public or secret, when it is written as a plain `envField.<type>({ context, access })` call.
// Anything else (a spread, a variable, a helper) is code. Also `env.validateSecrets` as written. The Secrets screen
// shows both beside the .env values (shared/properties/envSchema.ts).
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import {
  ENV_ACCESS,
  ENV_CONTEXTS,
  ENV_FIELD_TYPES,
  type EnvField,
  type EnvSchema,
  type ValidateSecrets,
} from '../../../shared/properties/configOptions/configOptionsContract';
import { ENV_SCHEMA_LIMITS } from '../../../shared/properties/envSchema';
import { effectiveProperty, hasSpread, propertyName, type ConfigTree } from '../astroConfig/configAst';
import { innermost, settingAt } from '../astroConfig/configPaths';

function schemaObject(tree: ConfigTree): ts.ObjectLiteralExpression | 'none' | 'code' {
  const options = tree.options;
  if (options === undefined) {
    return 'code';
  }
  const env = effectiveProperty(tree, options, 'env');
  if (env.kind !== 'property') {
    return env.kind === 'unset' ? 'none' : 'code';
  }
  const object = ts.isPropertyAssignment(env.property) ? innermost(env.property.initializer) : undefined;
  if (object === undefined || !ts.isObjectLiteralExpression(object)) {
    return 'code';
  }
  const schema = effectiveProperty(tree, object, 'schema');
  if (schema.kind !== 'property') {
    return schema.kind === 'unset' ? 'none' : 'code';
  }
  const fields = ts.isPropertyAssignment(schema.property) ? innermost(schema.property.initializer) : undefined;
  if (fields === undefined || !ts.isObjectLiteralExpression(fields) || hasSpread(fields)) {
    return 'code';
  }
  return fields;
}

function stringOption(object: ts.ObjectLiteralExpression, key: string): string | undefined {
  const property = object.properties.find((each) => propertyName(each) === key);
  if (property === undefined || !ts.isPropertyAssignment(property)) {
    return undefined;
  }
  const value = innermost(property.initializer);
  return ts.isStringLiteralLike(value) ? value.text : undefined;
}

function booleanOption(object: ts.ObjectLiteralExpression, key: string): boolean | undefined {
  const property = object.properties.find((each) => propertyName(each) === key);
  if (property === undefined || !ts.isPropertyAssignment(property)) {
    return undefined;
  }
  const value = innermost(property.initializer);
  if (value.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  return value.kind === ts.SyntaxKind.FalseKeyword ? false : undefined;
}

// `NAME: envField.string({ context: 'server', access: 'secret' })`: its type, context and access; else code.
function fieldOf(name: string, initializer: ts.Expression): EnvField {
  const call = innermost(initializer);
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) || call.arguments.length > 1) {
    return { kind: 'code', name };
  }
  const member = call.expression.name.text;
  const type = ENV_FIELD_TYPES.find((each) => each === member);
  const argument = call.arguments[0];
  const options = argument === undefined ? undefined : innermost(argument);
  if (type === undefined || options === undefined || !ts.isObjectLiteralExpression(options) || hasSpread(options)) {
    return { kind: 'code', name };
  }
  const contextText = stringOption(options, 'context');
  const accessText = stringOption(options, 'access');
  const context = ENV_CONTEXTS.find((each) => each === contextText);
  const access = ENV_ACCESS.find((each) => each === accessText);
  if ((contextText !== undefined && context === undefined) || (accessText !== undefined && access === undefined)) {
    return { kind: 'code', name };
  }
  return { kind: 'field', name, type, context, access, optional: booleanOption(options, 'optional') === true };
}

export function envSchemaOf(tree: ConfigTree | undefined): EnvSchema {
  if (tree === undefined) {
    return { kind: 'code' };
  }
  const fields = schemaObject(tree);
  if (fields === 'none' || fields === 'code') {
    return { kind: fields };
  }
  const read = fields.properties.flatMap((property): readonly EnvField[] => {
    const name = propertyName(property);
    if (name === undefined || name.length > ENV_SCHEMA_LIMITS.nameCharsMax) {
      return [];
    }
    return [ts.isPropertyAssignment(property) ? fieldOf(name, property.initializer) : { kind: 'code', name }];
  });
  const unique = read.filter((field, index) => read.findIndex((each) => each.name === field.name) === index);
  const listed = unique.slice(0, ENV_SCHEMA_LIMITS.fieldsMax);
  assert(listed.length <= ENV_SCHEMA_LIMITS.fieldsMax, 'The listed fields are bounded');
  return { kind: 'fields', fields: listed };
}

export function validateSecretsOf(tree: ConfigTree | undefined): ValidateSecrets {
  const setting = settingAt(tree, ['env', 'validateSecrets']);
  if (setting.kind !== 'value') {
    return { kind: setting.kind };
  }
  return typeof setting.value === 'boolean' ? { kind: 'value', value: setting.value } : { kind: 'code' };
}
