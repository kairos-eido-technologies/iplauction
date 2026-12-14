import { Suspense } from "react";
import { RoomShell } from "@/components/room/room-shell";

async function RoomContent({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <RoomShell code={code} />;
}

export default function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#060A1B] flex items-center justify-center text-sm text-slate-300">
          Loading auction room...
        </div>
      }
    >
      <RoomContent params={params} />
    </Suspense>
  );
}
