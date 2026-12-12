const objectProto = Object.prototype;

export function isPrototype(value: unknown): boolean {
  const Ctor = value && (value as { constructor?: unknown }).constructor;
  const proto = (typeof Ctor == "function" && Ctor.prototype) || objectProto;

  return value === proto;
}
