import { supabase } from "@/integrations/supabase/client";

export interface Profile {
  id: string;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  avatar_color: string | null;
  avatar_icon: string | null;
  banner_color: string | null;
  banner_url: string | null;
  favorite_stratagem: string | null;
  created_at?: string | null;
}

export interface PlayerStats {
  user_id: string;
  runs: number;
  codes: number;
  arrows: number;
  best_combo: number;
  perfect_codes: number;
  disruptors_destroyed: number;
  perfect_runs: number;
  best_round: number;
  fastest_code_ms: number;
  playtime_seconds: number;
  /** Lifetime completions per stratagem category; null until the column exists. */
  category_deployments?: Record<string, number> | null;
}

export interface FriendEntry {
  friendshipId: string;
  /** The other player in the friendship. */
  user: Profile;
  status: "pending" | "accepted" | "declined";
  /** True when the signed-in player sent the request. */
  outgoing: boolean;
}

export const PROFILE_FIELDS =
  "id, username, bio, avatar_url, avatar_color, avatar_icon, banner_color, banner_url, favorite_stratagem, created_at";

const fallbackProfile = (id: string): Profile => ({
  id,
  username: "HELLDIVER",
  bio: null,
  avatar_url: null,
  avatar_color: null,
  avatar_icon: null,
  banner_color: null,
  banner_url: null,
  favorite_stratagem: null,
});

/** Every friendship the player is part of, with the other side's profile. */
export async function fetchFriends(userId: string): Promise<FriendEntry[]> {
  const { data, error } = await supabase
    .from("friendships")
    .select("id, requester_id, addressee_id, status")
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

  if (error) throw error;
  if (!data || data.length === 0) return [];

  const otherIds = data.map((row) =>
    row.requester_id === userId ? row.addressee_id : row.requester_id
  );

  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .in("id", otherIds);

  if (profileError) throw profileError;

  return data.map((row) => {
    const otherId = row.requester_id === userId ? row.addressee_id : row.requester_id;
    return {
      friendshipId: row.id,
      user: profiles?.find((p) => p.id === otherId) ?? fallbackProfile(otherId),
      status: row.status,
      outgoing: row.requester_id === userId,
    };
  });
}

/** Accepted friends only, ids included. */
export async function fetchFriendIds(userId: string): Promise<string[]> {
  const friends = await fetchFriends(userId);
  return friends.filter((f) => f.status === "accepted").map((f) => f.user.id);
}

export async function searchProfiles(query: string, excludeIds: string[] = []): Promise<Profile[]> {
  const term = query.trim();
  if (term.length < 2) return [];

  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .ilike("username", `%${term}%`)
    .limit(12);

  if (error) throw error;
  return (data ?? []).filter((p) => !excludeIds.includes(p.id));
}

export async function fetchProfileByUsername(username: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .ilike("username", username)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

export async function fetchProfileById(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_FIELDS)
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data ?? null;
}

export async function fetchPlayerStats(userId: string): Promise<PlayerStats | null> {
  const { data, error } = await supabase
    .from("player_stats")
    .select(
      "user_id, runs, codes, arrows, best_combo, perfect_codes, disruptors_destroyed, perfect_runs, best_round, fastest_code_ms, playtime_seconds"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) return null; // table may not exist yet
  if (!data) return null;

  // Fetched separately: if CATEGORY_STATS_SETUP.md has not been applied yet the
  // column is missing and only these counters are unavailable, never the rest.
  const { data: categories } = await supabase
    .from("player_stats")
    .select("category_deployments")
    .eq("user_id", userId)
    .maybeSingle();

  return {
    ...data,
    category_deployments: categories?.category_deployments ?? null,
  };
}

export async function sendFriendRequest(requesterId: string, addresseeId: string) {
  const { error } = await supabase.from("friendships").insert({
    requester_id: requesterId,
    addressee_id: addresseeId,
    status: "pending",
  });
  if (error) throw error;
}

export async function respondToRequest(friendshipId: string, status: "accepted" | "declined") {
  const { error } = await supabase
    .from("friendships")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", friendshipId);
  if (error) throw error;
}

export async function removeFriendship(friendshipId: string) {
  const { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
  if (error) throw error;
}

/** Uploads a profile image and returns a cache-busted public URL. */
export async function uploadProfileImage(
  bucket: "avatars" | "banners",
  userId: string,
  file: File
): Promise<string> {
  const extension = file.name.split(".").pop()?.toLowerCase() || "png";
  const path = `${userId}/${bucket === "avatars" ? "avatar" : "banner"}.${extension}`;

  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    upsert: true,
    cacheControl: "3600",
    contentType: file.type || "image/png",
  });

  if (error) throw error;

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return `${data.publicUrl}?v=${Date.now()}`;
}
