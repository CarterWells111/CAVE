import { render, screen } from "@testing-library/react-native";

import { UnderageExitPage } from "./underage-exit-page";

test("blocks underage users with only a static instruction to close the app", () => {
  render(<UnderageExitPage />);

  expect(screen.getByRole("header", { name: "内界仅向成年人开放" })).toBeTruthy();
  expect(screen.getByText(/妳未满 18 岁，暂时无法继续。\s*请关闭应用。/u)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  expect(screen.queryByText(/旅程|称呼|返回|登录|AI|跳到声明/u)).toBeNull();
});
