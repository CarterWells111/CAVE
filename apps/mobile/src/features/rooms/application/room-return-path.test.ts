import { roomReturnPath } from "./room-return-path";

test("only supported room paths survive the login return", () => {
  const token = "opaque_token-1234567890";
  expect(roomReturnPath(`/join?invite=${token}`)).toBe(`/join?invite=${token}`);
  expect(roomReturnPath("/(tabs)/rooms")).toBe("/(tabs)/rooms");
  expect(roomReturnPath("/rooms/start?scenario=first-overnight")).toBe("/rooms/start?scenario=first-overnight");
  expect(roomReturnPath("/rooms/start?scenario=pause")).toBeNull();
  expect(roomReturnPath("/rooms/start?scenario=adjust")).toBeNull();
  expect(roomReturnPath("/rooms/start")).toBeNull();
  expect(roomReturnPath("/rooms/choose")).toBeNull();
  expect(roomReturnPath("/rooms/room_123")).toBe("/rooms/room_123");
  expect(roomReturnPath("/join?invite=%ZZ")).toBeNull();
  expect(roomReturnPath("/join?invite=short")).toBeNull();
  expect(roomReturnPath("https://example.com/join?invite=opaque_token-1234567890")).toBeNull();
});
