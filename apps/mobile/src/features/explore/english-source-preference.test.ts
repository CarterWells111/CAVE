jest.mock("expo-secure-store", () => ({ getItem: jest.fn(), setItem: jest.fn() }));

function startSession() {
  let prompt!: typeof import("./english-source-preference");
  let store!: jest.Mocked<typeof import("expo-secure-store")>;
  jest.isolateModules(() => {
    store = jest.requireMock("expo-secure-store");
    prompt = jest.requireActual("./english-source-preference");
  });
  return { store, ...prompt };
}

it("remembers only a confirmed opt-out across app launches", () => {
  const first = startSession();
  expect(first.shouldShowEnglishPrompt()).toBe(true);
  first.acknowledgeEnglishPrompt(false);
  expect(first.shouldShowEnglishPrompt()).toBe(false);
  expect(first.store.setItem).not.toHaveBeenCalled();

  const second = startSession();
  expect(second.shouldShowEnglishPrompt()).toBe(true);
  second.acknowledgeEnglishPrompt(true);
  expect(second.store.setItem).toHaveBeenCalledTimes(1);
  const [key, value] = second.store.setItem.mock.calls[0]!;
  expect(value).toBe("1");

  const third = startSession();
  third.store.getItem.mockImplementation((name) => name === key ? value : null);
  expect(third.shouldShowEnglishPrompt()).toBe(false);
});

it("continues in memory when device storage is unavailable", () => {
  const session = startSession();
  const unavailable = () => { throw new Error("unavailable"); };
  session.store.getItem.mockImplementation(unavailable);
  session.store.setItem.mockImplementation(unavailable);
  expect(session.shouldShowEnglishPrompt()).toBe(true);
  session.acknowledgeEnglishPrompt(true);
  expect(session.shouldShowEnglishPrompt()).toBe(false);
});
