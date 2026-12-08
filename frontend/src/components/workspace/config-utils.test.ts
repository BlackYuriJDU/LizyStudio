/**
 * Tests for ConfigForm utility functions extracted for testability.
 * Covers: resolveSchema, getNestedValue, setNestedValue
 */
import { describe, expect, it } from "vitest";
import {
  type Defs,
  getNestedValue,
  isNullableUnion,
  resolveSchema,
  type SchemaProperty,
  setNestedValue,
} from "./config-utils";

describe("setNestedValue", () => {
  it("sets a top-level key", () => {
    const obj = { a: 1, b: 2 };
    const result = setNestedValue(obj, ["a"], 10);
    expect(result).toEqual({ a: 10, b: 2 });
  });

  it("does not mutate original object", () => {
    const obj = { a: 1 };
    const result = setNestedValue(obj, ["a"], 2);
    expect(obj.a).toBe(1);
    expect(result.a).toBe(2);
  });

  it("sets a nested key", () => {
    const obj = { model: { name: "lgbm", params: { lr: 0.1 } } };
    const result = setNestedValue(obj, ["model", "params", "lr"], 0.01);
    expect(
      (
        (result.model as Record<string, unknown>).params as Record<
          string,
          unknown
        >
      ).lr,
    ).toBe(0.01);
  });

  it("preserves arrays when editing a child field of an array item", () => {
    const obj = {
      steps: [
        { name: "first", enabled: true },
        { name: "second", enabled: false },
      ],
    };

    const result = setNestedValue(obj, ["steps", "1", "name"], "updated");

    expect(Array.isArray(result.steps)).toBe(true);
    expect(result.steps).toEqual([
      { name: "first", enabled: true },
      { name: "updated", enabled: false },
    ]);
    expect(result.steps).not.toBe(obj.steps);
    expect((result.steps as unknown[])[0]).toBe(obj.steps[0]);
    expect(obj.steps[1]).toEqual({ name: "second", enabled: false });
  });

  it("creates intermediate objects if missing", () => {
    const obj = {};
    const result = setNestedValue(obj, ["a", "b", "c"], 42);
    expect(getNestedValue(result, ["a", "b", "c"])).toBe(42);
  });

  it("handles single-element path", () => {
    const result = setNestedValue({}, ["key"], "value");
    expect(result).toEqual({ key: "value" });
  });
});

describe("getNestedValue", () => {
  it("returns top-level value", () => {
    expect(getNestedValue({ a: 1 }, ["a"])).toBe(1);
  });

  it("returns nested value", () => {
    const obj = { model: { params: { lr: 0.1 } } };
    expect(getNestedValue(obj, ["model", "params", "lr"])).toBe(0.1);
  });

  it("returns undefined for missing path", () => {
    expect(getNestedValue({ a: 1 }, ["b"])).toBeUndefined();
  });

  it("returns undefined for null intermediate", () => {
    expect(getNestedValue({ a: null }, ["a", "b"])).toBeUndefined();
  });

  it("returns undefined for non-object intermediate", () => {
    expect(getNestedValue({ a: 42 }, ["a", "b"])).toBeUndefined();
  });

  it("returns the root object for empty path", () => {
    const obj = { a: 1 };
    expect(getNestedValue(obj, [])).toEqual(obj);
  });
});

// --- resolveSchema ---

describe("resolveSchema", () => {
  it("resolves a simple $ref", () => {
    const prop: SchemaProperty = { $ref: "#/$defs/MyType" };
    const defs: Defs = { MyType: { type: "string", title: "My Type" } };
    const result = resolveSchema(prop, defs);
    expect(result.type).toBe("string");
    expect(result.title).toBe("My Type");
  });

  it("preserves prop-level title over ref title", () => {
    const prop: SchemaProperty = {
      $ref: "#/$defs/MyType",
      title: "Override",
    };
    const defs: Defs = { MyType: { type: "string", title: "Original" } };
    const result = resolveSchema(prop, defs);
    expect(result.title).toBe("Override");
  });

  it("detects circular $ref and returns prop as-is", () => {
    const prop: SchemaProperty = { $ref: "#/$defs/Recursive" };
    const defs: Defs = { Recursive: { $ref: "#/$defs/Recursive" } };
    const result = resolveSchema(prop, defs);
    // The second resolution returns the inner prop unchanged (cycle guard)
    expect(result.$ref).toBe("#/$defs/Recursive");
  });

  it("resolves anyOf with null (Optional pattern)", () => {
    const prop: SchemaProperty = {
      title: "Learning Rate",
      anyOf: [{ type: "number" }, { type: "null" }],
    };
    const result = resolveSchema(prop, {});
    expect(result.type).toBe("number");
    expect(result.nullable).toBe(true);
    expect(result.title).toBe("Learning Rate");
  });

  it("resolves anyOf without null", () => {
    const prop: SchemaProperty = {
      anyOf: [{ type: "string" }],
    };
    const result = resolveSchema(prop, {});
    expect(result.type).toBe("string");
    expect(result.nullable).toBeUndefined();
  });

  it("returns prop unchanged when $ref target not found", () => {
    const prop: SchemaProperty = { $ref: "#/$defs/Missing" };
    const result = resolveSchema(prop, {});
    expect(result.$ref).toBe("#/$defs/Missing");
  });

  it("handles plain property without $ref or anyOf", () => {
    const prop: SchemaProperty = {
      type: "integer",
      title: "Max Depth",
      default: -1,
    };
    const result = resolveSchema(prop, {});
    expect(result).toEqual(prop);
  });

  it("resolves anyOf with multiple non-null types and exposes alternatives", () => {
    const typeA: SchemaProperty = {
      type: "object",
      title: "TypeA",
      properties: { x: { type: "number" } },
    };
    const typeB: SchemaProperty = {
      type: "object",
      title: "TypeB",
      properties: { y: { type: "string" } },
    };
    const prop: SchemaProperty = {
      title: "MyUnion",
      anyOf: [typeA, typeB],
    };
    const result = resolveSchema(prop, {});
    // Should expose alternatives so UI can render a type selector
    expect(result.alternatives).toBeDefined();
    expect(result.alternatives).toHaveLength(2);
    expect(result.alternatives?.[0].title).toBe("TypeA");
    expect(result.alternatives?.[1].title).toBe("TypeB");
    // Title should be preserved
    expect(result.title).toBe("MyUnion");
  });

  it("resolves anyOf with null + multiple non-null types and sets nullable + alternatives", () => {
    const typeA: SchemaProperty = { type: "object", title: "A" };
    const typeB: SchemaProperty = { type: "object", title: "B" };
    const prop: SchemaProperty = {
      title: "NullableUnion",
      anyOf: [typeA, { type: "null" }, typeB],
    };
    const result = resolveSchema(prop, {});
    expect(result.nullable).toBe(true);
    expect(result.alternatives).toHaveLength(2);
    expect(result.title).toBe("NullableUnion");
  });

  it("resolves anyOf with multiple non-null types and picks matching alternative by currentValue shape", () => {
    const typeA: SchemaProperty = {
      type: "object",
      title: "TypeA",
      properties: { kind: { const: "a" }, x: { type: "number" } },
    };
    const typeB: SchemaProperty = {
      type: "object",
      title: "TypeB",
      properties: { kind: { const: "b" }, y: { type: "string" } },
    };
    const prop: SchemaProperty = { anyOf: [typeA, typeB] };
    // When current value has kind="b", should resolve to TypeB as primary
    const result = resolveSchema(prop, {}, { kind: "b", y: "hello" });
    expect(result.properties?.y).toBeDefined();
  });

  it("does not match an alternative whose const is 'undefined' when the value lacks the key", () => {
    const literalUndefined: SchemaProperty = {
      type: "object",
      title: "LiteralUndefined",
      properties: { kind: { const: "undefined" } },
    };
    const typeB: SchemaProperty = {
      type: "object",
      title: "TypeB",
      properties: { other: { const: "b" } },
    };
    const prop: SchemaProperty = { anyOf: [literalUndefined, typeB] };
    const result = resolveSchema(prop, {}, { other: "b" });
    expect(result.activeAlternativeIndex).toBe(1);
  });

  it("compares anyOf consts strictly, without coercing through String()", () => {
    const numberConst: SchemaProperty = {
      type: "object",
      title: "NumberConst",
      properties: { kind: { const: 1 } },
    };
    const stringConst: SchemaProperty = {
      type: "object",
      title: "StringConst",
      properties: { kind: { const: "1" } },
    };
    const prop: SchemaProperty = { anyOf: [numberConst, stringConst] };
    expect(resolveSchema(prop, {}, { kind: "1" }).activeAlternativeIndex).toBe(
      1,
    );
    expect(resolveSchema(prop, {}, { kind: 1 }).activeAlternativeIndex).toBe(0);
  });

  it("does not treat true and 'true' as the same anyOf const", () => {
    const booleanConst: SchemaProperty = {
      type: "object",
      title: "BooleanConst",
      properties: { kind: { const: true } },
    };
    const stringConst: SchemaProperty = {
      type: "object",
      title: "StringConst",
      properties: { kind: { const: "true" } },
    };
    const prop: SchemaProperty = { anyOf: [booleanConst, stringConst] };
    expect(
      resolveSchema(prop, {}, { kind: "true" }).activeAlternativeIndex,
    ).toBe(1);
    expect(resolveSchema(prop, {}, { kind: true }).activeAlternativeIndex).toBe(
      0,
    );
  });
});

it("resolves oneOf with discriminator — picks matching variant", () => {
  const variantA: SchemaProperty = {
    type: "object",
    title: "VariantA",
    properties: {
      kind: { const: "a" },
      x: { type: "number" },
    },
  };
  const variantB: SchemaProperty = {
    type: "object",
    title: "VariantB",
    properties: {
      kind: { const: "b" },
      y: { type: "string" },
    },
  };
  const prop: SchemaProperty = {
    title: "Discriminated",
    oneOf: [variantA, variantB],
    discriminator: { propertyName: "kind" },
  };
  // Value with kind="b" should resolve to VariantB
  const result = resolveSchema(prop, {}, { kind: "b", y: "hello" });
  expect(result.properties?.y).toBeDefined();
  expect(result.title).toBe("Discriminated");
});

it("resolves oneOf with discriminator — falls back to first variant when no match", () => {
  const variantA: SchemaProperty = {
    type: "object",
    title: "VariantA",
    properties: {
      kind: { const: "a" },
      x: { type: "number" },
    },
  };
  const variantB: SchemaProperty = {
    type: "object",
    title: "VariantB",
    properties: {
      kind: { const: "b" },
      y: { type: "string" },
    },
  };
  const prop: SchemaProperty = {
    title: "Discriminated",
    oneOf: [variantA, variantB],
    discriminator: { propertyName: "kind" },
  };
  // Value with kind="unknown" — no match → falls back to first variant
  const result = resolveSchema(prop, {}, { kind: "unknown" });
  expect(result.properties?.x).toBeDefined();
  expect(result.title).toBe("Discriminated");
});

it("resolves oneOf with discriminator — no currentValue uses first variant", () => {
  const variantA: SchemaProperty = {
    type: "object",
    title: "VariantA",
    properties: {
      kind: { const: "a" },
      x: { type: "number" },
    },
  };
  const prop: SchemaProperty = {
    title: "Disc",
    oneOf: [variantA],
    discriminator: { propertyName: "kind" },
  };
  const result = resolveSchema(prop, {});
  expect(result.title).toBe("Disc");
});

it("resolves oneOf without discriminator — uses first variant", () => {
  const variantA: SchemaProperty = {
    type: "object",
    title: "First",
    properties: { a: { type: "number" } },
  };
  const variantB: SchemaProperty = {
    type: "object",
    title: "Second",
    properties: { b: { type: "string" } },
  };
  const prop: SchemaProperty = {
    title: "NoDisc",
    oneOf: [variantA, variantB],
  };
  const result = resolveSchema(prop, {});
  expect(result.title).toBe("NoDisc");
  expect(result.properties?.a).toBeDefined();
});

// --- isNullableUnion ---

describe("isNullableUnion", () => {
  it("returns true for [T, null] pattern (Optional<T>)", () => {
    const anyOf: SchemaProperty[] = [{ type: "number" }, { type: "null" }];
    expect(isNullableUnion(anyOf)).toBe(true);
  });

  it("returns true for [null, T] pattern", () => {
    const anyOf: SchemaProperty[] = [{ type: "null" }, { type: "string" }];
    expect(isNullableUnion(anyOf)).toBe(true);
  });

  it("returns false for [T1, T2] — discriminated union", () => {
    const anyOf: SchemaProperty[] = [
      { type: "object", title: "A" },
      { type: "object", title: "B" },
    ];
    expect(isNullableUnion(anyOf)).toBe(false);
  });

  it("returns false for empty array", () => {
    expect(isNullableUnion([])).toBe(false);
  });

  it("returns false for single non-null type", () => {
    expect(isNullableUnion([{ type: "string" }])).toBe(false);
  });

  it("returns true when exactly one non-null type exists alongside null", () => {
    const anyOf: SchemaProperty[] = [
      { type: "object", properties: { x: { type: "number" } } },
      { type: "null" },
    ];
    expect(isNullableUnion(anyOf)).toBe(true);
  });

  it("returns false for null + multiple non-null types", () => {
    const anyOf: SchemaProperty[] = [
      { type: "object", title: "A" },
      { type: "null" },
      { type: "object", title: "B" },
    ];
    expect(isNullableUnion(anyOf)).toBe(false);
  });
});
