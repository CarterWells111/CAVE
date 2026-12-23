import { RoomAccess } from "../../src/features/rooms/ui/room-access";
import { RoomListPage } from "../../src/features/rooms/ui/room-pages";

export default function RoomsTab() {
  return <RoomAccess returnTo="/(tabs)/rooms"><RoomListPage /></RoomAccess>;
}
