import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PrefacePage } from "./preface-page";

const actionLabel = "我已了解，选择旅程";

test("mounts the preface inside the shared guided scroll screen", () => {
  const route = readFileSync(join(__dirname, "../../../../../app/journey/preface.tsx"), "utf8");
  expect(route).toContain("JourneyGuidedScrollScreen");
  expect(route).not.toContain("<Screen>");
});

test("the first screen shows the note with a display-only default and a settings hint", async () => {
  const onConfirm = jest.fn();
  render(<PrefacePage actionLabel={actionLabel} onConfirm={onConfirm} />);
  expect(screen.getByText(/让妳好奇/u)).toBeTruthy();
  expect(screen.getByText(/界面称呼可在「我的」的设置中调整/u)).toBeTruthy();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByText("这样称呼我")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(onConfirm).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(screen.getByRole("button", { name: actionLabel })); });
  expect(onConfirm.mock.calls).toEqual([[]]);
});

test.each(["你", "妳"] as const)("preserves legacy %s without advancing when signing in", (address) => {
  const onConfirm = jest.fn();
  const onSignIn = jest.fn();
  render(<PrefacePage actionLabel={actionLabel} legacyAddress={address} onConfirm={onConfirm} onSignIn={onSignIn} />);
  expect(screen.getByText(new RegExp("让" + address + "好奇", "u"))).toBeTruthy();
  fireEvent.press(screen.getByRole("link", { name: "登录后保存现有选择" }));
  expect(onSignIn).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
});

test("sign-in cannot race confirmation of the note", async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  render(<PrefacePage actionLabel={actionLabel} onConfirm={() => pending} onSignIn={jest.fn()} />);
  fireEvent.press(screen.getByRole("button", { name: actionLabel }));
  expect(screen.queryByRole("link")).toBeNull();
  await act(async () => finish());
  expect(screen.getByRole("link")).toBeTruthy();
});
