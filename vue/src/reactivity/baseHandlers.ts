class MutableReactiveHandler implements ProxyHandler<object> {
  get(target: object, key: string | symbol, receiver: object): any {
    return Reflect.get(target, key, receiver);
  }

  set(
    target: object,
    key: string | symbol,
    value: unknown,
    receiver: object,
  ): boolean {
    return Reflect.set(target, key, value, receiver);
  }
}

export const mutableHandlers: ProxyHandler<object> =
  new MutableReactiveHandler();
