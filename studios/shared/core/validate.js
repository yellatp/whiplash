(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory();
  root.FK = Object.assign(root.FK || {}, api);
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SUPPORTED = new Set([
    '$schema', '$id', 'title', 'description', 'default', 'type', 'const', 'enum',
    'required', 'properties', 'additionalProperties', 'items', 'minItems', 'minLength',
    'minimum', 'maximum', 'pattern', 'minProperties', 'maxItems', 'maxLength',
  ]);

  function deepEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function typeMatches(type, data) {
    switch (type) {
      case 'object':
        return data !== null && typeof data === 'object' && !Array.isArray(data);
      case 'array':
        return Array.isArray(data);
      case 'string':
        return typeof data === 'string';
      case 'integer':
        return typeof data === 'number' && Number.isInteger(data);
      case 'number':
        return typeof data === 'number' && Number.isFinite(data);
      case 'boolean':
        return typeof data === 'boolean';
      case 'null':
        return data === null;
      default:
        return false;
    }
  }

  function validateSchema(schema, data, at, errors) {
    const path = at || '$';
    const list = errors || [];
    if (schema === true) return list;
    if (schema === false) {
      list.push(`${path}: schema is false`);
      return list;
    }
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
      list.push(`${path}: schema node must be an object or boolean`);
      return list;
    }
    for (const key of Object.keys(schema)) {
      if (!SUPPORTED.has(key)) {
        list.push(`${path}: unsupported schema keyword "${key}"`);
        return list;
      }
    }
    if (Object.prototype.hasOwnProperty.call(schema, 'const') && !deepEqual(data, schema.const)) {
      list.push(`${path}: value must equal ${JSON.stringify(schema.const)}`);
    }
    if (Array.isArray(schema.enum) && !schema.enum.some((value) => deepEqual(value, data))) {
      list.push(`${path}: value must be one of ${JSON.stringify(schema.enum)}`);
    }
    if (schema.type) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type];
      if (!types.some((type) => typeMatches(type, data))) {
        list.push(`${path}: expected type ${types.join(' or ')}`);
        return list;
      }
    }
    if (typeof data === 'string') {
      if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
        list.push(`${path}: shorter than ${schema.minLength} characters`);
      }
      if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
        list.push(`${path}: longer than ${schema.maxLength} characters`);
      }
      if (typeof schema.pattern === 'string') {
        try {
          if (!new RegExp(schema.pattern).test(data)) {
            list.push(`${path}: does not match pattern ${schema.pattern}`);
          }
        } catch (_) {
          list.push(`${path}: invalid schema pattern`);
        }
      }
    }
    if (typeof data === 'number') {
      if (typeof schema.minimum === 'number' && data < schema.minimum) {
        list.push(`${path}: below minimum ${schema.minimum}`);
      }
      if (typeof schema.maximum === 'number' && data > schema.maximum) {
        list.push(`${path}: above maximum ${schema.maximum}`);
      }
    }
    if (Array.isArray(data)) {
      if (typeof schema.minItems === 'number' && data.length < schema.minItems) {
        list.push(`${path}: fewer than ${schema.minItems} items`);
      }
      if (typeof schema.maxItems === 'number' && data.length > schema.maxItems) {
        list.push(`${path}: more than ${schema.maxItems} items`);
      }
      if (schema.items !== undefined) {
        data.forEach((item, index) => {
          validateSchema(schema.items, item, `${path}[${index}]`, list);
        });
      }
    }
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
      const keys = Object.keys(data);
      if (typeof schema.minProperties === 'number' && keys.length < schema.minProperties) {
        list.push(`${path}: fewer than ${schema.minProperties} properties`);
      }
      if (Array.isArray(schema.required)) {
        for (const key of schema.required) {
          if (!Object.prototype.hasOwnProperty.call(data, key)) {
            list.push(`${path}: missing required property "${key}"`);
          }
        }
      }
      const props = schema.properties || {};
      for (const key of Object.keys(props)) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          validateSchema(props[key], data[key], `${path}.${key}`, list);
        }
      }
      const extra = keys.filter((key) => !Object.prototype.hasOwnProperty.call(props, key));
      if (schema.additionalProperties === false) {
        for (const key of extra) {
          list.push(`${path}: additional property "${key}" is not allowed`);
        }
      } else if (
        schema.additionalProperties !== undefined &&
        schema.additionalProperties !== true &&
        typeof schema.additionalProperties === 'object'
      ) {
        for (const key of extra) {
          validateSchema(schema.additionalProperties, data[key], `${path}.${key}`, list);
        }
      } else if (
        schema.additionalProperties !== undefined &&
        schema.additionalProperties !== true &&
        schema.additionalProperties !== false
      ) {
        list.push(`${path}: unsupported additionalProperties form`);
      }
    }
    return list;
  }

  return { validateSchema };
});
