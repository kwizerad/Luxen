"use client";

import { Globe, Users, Loader2, ArrowRight } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";

export interface PublicRoomSummary {
  id: string;
  room_code: string;
  category_id: string;
  category_name: string;
  language: string;
  status: string;
  creator_id: string;
  creator_name: string;
  creator_avatar?: string | null;
  participant_count: number;
  is_joined?: boolean;
  is_creator?: boolean;
}

interface PublicRoomsListProps {
  rooms: PublicRoomSummary[];
  joiningRoomId?: string | null;
  onJoin: (room: PublicRoomSummary) => void;
  className?: string;
}

export function PublicRoomsList({
  rooms,
  joiningRoomId,
  onJoin,
  className,
}: PublicRoomsListProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  if (!rooms || rooms.length === 0) return null;

  return (
    <div className={cn("space-y-2.5", className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Globe className="h-3.5 w-3.5 text-emerald-500" />
        <span>
          {isRw ? "Ibyumba rusange" : isFr ? "Salles publiques" : "Public Rooms"}
        </span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{rooms.length}</span>
      </div>

      <div className="rounded-xl border border-border/70 bg-card/50 dark:bg-zinc-900/40 divide-y divide-border/50 overflow-hidden">
        {rooms.map((room) => {
          const isJoining = joiningRoomId === room.id;
          return (
            <div
              key={room.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-muted/30 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar className="h-8 w-8 ring-1 ring-border/50 shrink-0">
                  {room.creator_avatar ? (
                    <AvatarImage src={room.creator_avatar} alt={room.creator_name} />
                  ) : (
                    <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                      {(room.creator_name || "?").slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  )}
                </Avatar>

                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">
                    {room.category_name}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground truncate tabular-nums">
                    <span className="truncate">{room.creator_name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{room.language}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      <Users className="h-3 w-3" />
                      {room.participant_count}
                    </span>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                variant={room.is_creator || room.is_joined ? "outline" : "default"}
                disabled={isJoining}
                onClick={() => onJoin(room)}
                className="h-8 px-3 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer"
              >
                {isJoining ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    <span>
                      {room.is_creator || room.is_joined
                        ? isRw
                          ? "Fungura"
                          : isFr
                          ? "Ouvrir"
                          : "Open"
                        : isRw
                        ? "Injira"
                        : isFr
                        ? "Rejoindre"
                        : "Join"}
                    </span>
                    <ArrowRight className="h-3 w-3 ml-1" />
                  </>
                )}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
