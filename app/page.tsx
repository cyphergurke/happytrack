"use client";

import { useEffect, useMemo, useState } from "react";

type Area = {
  id: string;
  name: string;
};

type Reminder = {
  weekday: number;
  time: string;
};

type CheckIn = {
  id: string;
  date: string;
  ratings: Record<string, number>;
};

type Profile = {
  name: string;
  areas: Area[];
  reminder: Reminder;
  createdAt: string;
};

type AppState = {
  profile: Profile | null;
  checkIns: CheckIn[];
  lastReminderAt?: string;
  notificationsEnabled?: boolean;
};

const STORAGE_KEY = "happytrack:v1";
const MAX_AREAS = 10;
const MIN_AREAS = 5;

const AREA_SUGGESTIONS = [
  "Health",
  "Relationships",
  "Career",
  "Learning",
  "Mindfulness",
  "Finances",
  "Creativity",
  "Community",
  "Rest",
  "Purpose",
];

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const defaultReminder: Reminder = {
  weekday: 1,
  time: "20:00",
};

const emptyState: AppState = {
  profile: null,
  checkIns: [],
};

function readState(): AppState {
  if (typeof window === "undefined") return emptyState;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return emptyState;
  try {
    const parsed = JSON.parse(raw) as AppState;
    return {
      ...emptyState,
      ...parsed,
      checkIns: parsed.checkIns ?? [],
    };
  } catch {
    return emptyState;
  }
}

function writeState(state: AppState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function createId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatDate(date: Date) {
  return date.toISOString();
}

function formatShortDate(value: string) {
  const date = new Date(value);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function buildIcs(reminder: Reminder, name: string) {
  const now = new Date();
  const uid = `${createId()}@happytrack`;
  const dtStamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const [hour, minute] = reminder.time.split(":").map((part) => Number(part));
  const next = new Date();
  next.setDate(next.getDate() + ((reminder.weekday - next.getDay() + 7) % 7));
  next.setHours(hour, minute, 0, 0);

  const dtStart = next.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const byDay = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][reminder.weekday];

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HappyTrack//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
    `SUMMARY:HappyTrack Check-in (${name})`,
    "DURATION:PT15M",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function downloadIcs(reminder: Reminder, name: string) {
  const blob = new Blob([buildIcs(reminder, name)], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "happytrack-reminder.ics";
  anchor.click();
  URL.revokeObjectURL(url);
}

function shouldFireReminder(reminder: Reminder, lastReminderAt?: string) {
  const now = new Date();
  const [hour, minute] = reminder.time.split(":").map((part) => Number(part));
  if (now.getDay() !== reminder.weekday) return false;
  if (now.getHours() !== hour || now.getMinutes() !== minute) return false;
  if (!lastReminderAt) return true;
  const last = new Date(lastReminderAt);
  return (
    last.getFullYear() !== now.getFullYear() ||
    last.getMonth() !== now.getMonth() ||
    last.getDate() !== now.getDate() ||
    last.getHours() !== now.getHours() ||
    last.getMinutes() !== now.getMinutes()
  );
}

function maybeNotify(title: string, body: string) {
  if (typeof window === "undefined") return;
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  navigator.serviceWorker?.getRegistration().then((registration) => {
    if (registration?.showNotification) {
      registration.showNotification(title, { body });
    } else {
      new Notification(title, { body });
    }
  });
}

function sparkline(values: Array<number | null>, totalPoints: number) {
  if (values.length === 0) return "";
  const numeric = values.filter((value): value is number => typeof value === "number");
  if (numeric.length === 0) return "";
  const max = Math.max(...numeric, 10);
  const min = Math.min(...numeric, 1);
  const span = max - min || 1;
  const points = values.flatMap((value, index) => {
    if (typeof value !== "number") return [];
    const x = (index / Math.max(totalPoints - 1, 1)) * 100;
    const y = 100 - ((value - min) / span) * 100;
    return `${x},${y}`;
  });
  return points.join(" ");
}

function reconcileAreas(areas: Area[], checkIns: CheckIn[]) {
  const areaIds = new Set(areas.map((area) => area.id));
  return checkIns.map((checkIn) => {
    const nextRatings: Record<string, number> = {};
    areas.forEach((area) => {
      const rating = checkIn.ratings[area.id];
      if (typeof rating === "number") {
        nextRatings[area.id] = rating;
      }
    });
    return { ...checkIn, ratings: nextRatings };
  });
}

export default function Home() {
  const [state, setState] = useState<AppState>(emptyState);
  const [hydrated, setHydrated] = useState(false);
  const [activeView, setActiveView] = useState<"dashboard" | "checkin" | "settings">(
    "dashboard",
  );
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [checkInIndex, setCheckInIndex] = useState(0);
  const [draftName, setDraftName] = useState("");
  const [draftAreas, setDraftAreas] = useState<Area[]>([]);
  const [areaInput, setAreaInput] = useState("");
  const [draftReminder, setDraftReminder] = useState<Reminder>(defaultReminder);
  const [draftRatings, setDraftRatings] = useState<Record<string, number>>({});
  const [hiddenAreaIds, setHiddenAreaIds] = useState<string[]>([]);

  useEffect(() => {
    const next = readState();
    setState(next);
    setDraftName(next.profile?.name ?? "");
    setDraftAreas(next.profile?.areas ?? []);
    setDraftReminder(next.profile?.reminder ?? defaultReminder);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      setState((prev) => ({ ...prev, notificationsEnabled: true }));
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeState(state);
  }, [state, hydrated]);

  useEffect(() => {
    const reminder = state.profile?.reminder;
    if (!reminder) return;
    const interval = window.setInterval(() => {
      if (!state.notificationsEnabled) return;
      if (!shouldFireReminder(reminder, state.lastReminderAt)) return;
      maybeNotify("HappyTrack reminder", "Time for your weekly check-in.");
      setState((prev) => ({ ...prev, lastReminderAt: new Date().toISOString() }));
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [state.profile?.reminder, state.notificationsEnabled, state.lastReminderAt]);

  const isOnboarded = Boolean(state.profile);
  const suggestionsAvailable = AREA_SUGGESTIONS.filter(
    (suggestion) => !draftAreas.some((area) => area.name === suggestion),
  );

  const checkInAreas = state.profile?.areas ?? [];
  const checkInsSorted = [...state.checkIns].sort((a, b) => b.date.localeCompare(a.date));

  const chartData = useMemo(() => {
    if (!state.profile) return [];
    const timeline = [...checkInsSorted].reverse();
    return state.profile.areas.map((area) => {
      const points = timeline.map((checkIn) => {
        const value = checkIn.ratings[area.id];
        return typeof value === "number" ? value : null;
      });
      return { area, points };
    });
  }, [state.profile, checkInsSorted]);

  const currentCheckInArea = checkInAreas[checkInIndex];

  const canAdvanceAreas = draftAreas.length >= MIN_AREAS && draftAreas.length <= MAX_AREAS;
  const nextOnboardingDisabled =
    (onboardingStep === 0 && draftName.trim().length < 2) ||
    (onboardingStep === 1 && !canAdvanceAreas);

  function addArea(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (draftAreas.some((area) => area.name.toLowerCase() === trimmed.toLowerCase())) return;
    if (draftAreas.length >= MAX_AREAS) return;
    setDraftAreas((prev) => [...prev, { id: createId(), name: trimmed }]);
    setAreaInput("");
  }

  function removeArea(id: string) {
    setDraftAreas((prev) => prev.filter((area) => area.id !== id));
  }

  function completeOnboarding() {
    const profile: Profile = {
      name: draftName.trim(),
      areas: draftAreas,
      reminder: draftReminder,
      createdAt: formatDate(new Date()),
    };
    setState((prev) => ({
      ...prev,
      profile,
      checkIns: reconcileAreas(draftAreas, prev.checkIns),
    }));
    setOnboardingStep(0);
    setActiveView("checkin");
    setDraftRatings({});
    setCheckInIndex(0);
  }

  function saveCheckIn() {
    if (!state.profile) return;
    const filledRatings = state.profile.areas.reduce<Record<string, number>>(
      (acc, area) => {
        acc[area.id] = draftRatings[area.id] ?? 6;
        return acc;
      },
      {},
    );
    const id = createId();
    const next: CheckIn = {
      id,
      date: formatDate(new Date()),
      ratings: filledRatings,
    };
    setState((prev) => ({ ...prev, checkIns: [next, ...prev.checkIns] }));
    setDraftRatings({});
    setCheckInIndex(0);
    setActiveView("dashboard");
  }

  function advanceCheckIn() {
    if (!currentCheckInArea) return;
    setDraftRatings((prev) => ({
      ...prev,
      [currentCheckInArea.id]: prev[currentCheckInArea.id] ?? 6,
    }));
    setCheckInIndex((prev) => Math.min(prev + 1, checkInAreas.length));
  }

  function updateProfile() {
    if (!state.profile) return;
    const nextProfile = {
      ...state.profile,
      name: draftName.trim(),
      areas: draftAreas,
      reminder: draftReminder,
    };
    setState((prev) => ({
      ...prev,
      profile: nextProfile,
      checkIns: reconcileAreas(draftAreas, prev.checkIns),
    }));
  }

  function deleteData() {
    setState(emptyState);
    setDraftName("");
    setDraftAreas([]);
    setDraftReminder(defaultReminder);
    setDraftRatings({});
    setHiddenAreaIds([]);
    setOnboardingStep(0);
    setActiveView("dashboard");
  }

  async function requestNotifications() {
    if (!("Notification" in window)) return;
    const permission = await Notification.requestPermission();
    setState((prev) => ({ ...prev, notificationsEnabled: permission === "granted" }));
  }

  function seedDemoData() {
    const profile = state.profile;
    if (!profile) return;
    const now = new Date();
    const seeded = Array.from({ length: 10 }, (_, index) => {
      const date = new Date(now);
      date.setDate(now.getDate() - (9 - index) * 7);
      const ratings = profile.areas.reduce<Record<string, number>>(
        (acc, area, areaIndex) => {
          const base = 3 + ((areaIndex * 2 + index) % 5);
          const wave = Math.sin((index * 0.7) + areaIndex) * 3;
          const drift = (areaIndex % 3) - 1;
          const jitter = ((index * 11 + areaIndex * 5) % 7) - 3;
          const value = Math.round(base + wave + drift + jitter);
          acc[area.id] = Math.min(10, Math.max(1, value));
          return acc;
        },
        {},
      );
      return {
        id: createId(),
        date: formatDate(date),
        ratings,
      };
    });
    setState((prev) => ({
      ...prev,
      checkIns: seeded,
      lastReminderAt: undefined,
    }));
  }

  function resetDemoData() {
    setState((prev) => ({
      ...prev,
      checkIns: [],
      lastReminderAt: undefined,
    }));
  }

  function toggleArea(id: string) {
    setHiddenAreaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 px-6">
        <div className="text-sm uppercase tracking-[0.3em] text-stone-400">
          HappyTrack loading
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-24 text-stone-900 sm:pb-0">
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 py-4">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-stone-400">
              HappyTrack
            </p>
            <h1 className="text-lg font-semibold">
              {state.profile?.name ? `Hi, ${state.profile.name}` : "Welcome"}
            </h1>
          </div>
          <div className="hidden items-center gap-1 sm:flex sm:gap-2">
            <button
              aria-label="Dashboard"
              aria-pressed={activeView === "dashboard"}
              className={`rounded-full border px-2 py-2 text-xs uppercase tracking-[0.2em] sm:px-3 sm:py-1 ${
                activeView === "dashboard"
                  ? "border-stone-900 bg-stone-900 text-stone-50"
                  : "border-stone-300"
              }`}
              onClick={() => setActiveView("dashboard")}
            >
              <span className="hidden sm:inline">Dashboard</span>
              <svg
                className="sm:hidden"
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="8" height="8" />
                <rect x="13" y="3" width="8" height="5" />
                <rect x="13" y="10" width="8" height="11" />
                <rect x="3" y="13" width="8" height="8" />
              </svg>
            </button>
            <button
              aria-label="Check-in"
              aria-pressed={activeView === "checkin"}
              className={`rounded-full border px-2 py-2 text-xs uppercase tracking-[0.2em] sm:px-3 sm:py-1 ${
                activeView === "checkin"
                  ? "border-stone-900 bg-stone-900 text-stone-50"
                  : "border-stone-300"
              }`}
              onClick={() => setActiveView("checkin")}
            >
              <span className="hidden sm:inline">Check-in</span>
              <svg
                className="sm:hidden"
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v8" />
                <path d="M8 12h8" />
              </svg>
            </button>
            <button
              aria-label="Settings"
              aria-pressed={activeView === "settings"}
              className={`rounded-full border px-2 py-2 text-xs uppercase tracking-[0.2em] sm:px-3 sm:py-1 ${
                activeView === "settings"
                  ? "border-stone-900 bg-stone-900 text-stone-50"
                  : "border-stone-300"
              }`}
              onClick={() => setActiveView("settings")}
            >
              <span className="hidden sm:inline">Settings</span>
              <svg
                className="sm:hidden"
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 6h10" />
                <path d="M18 6h2" />
                <circle cx="16" cy="6" r="2" />
                <path d="M4 12h4" />
                <path d="M12 12h8" />
                <circle cx="10" cy="12" r="2" />
                <path d="M4 18h6" />
                <path d="M14 18h6" />
                <circle cx="12" cy="18" r="2" />
              </svg>
            </button>
          </div>
        </div>
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-stone-50/95 backdrop-blur sm:hidden">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-around px-4 py-2">
          <button
            aria-label="Dashboard"
            aria-pressed={activeView === "dashboard"}
            className={`flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[10px] uppercase tracking-[0.2em] ${
              activeView === "dashboard"
                ? "bg-stone-900 text-stone-50"
                : "text-stone-600"
            }`}
            onClick={() => setActiveView("dashboard")}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="8" height="8" />
              <rect x="13" y="3" width="8" height="5" />
              <rect x="13" y="10" width="8" height="11" />
              <rect x="3" y="13" width="8" height="8" />
            </svg>
            Dashboard
          </button>
          <button
            aria-label="Check-in"
            aria-pressed={activeView === "checkin"}
            className={`flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[10px] uppercase tracking-[0.2em] ${
              activeView === "checkin"
                ? "bg-stone-900 text-stone-50"
                : "text-stone-600"
            }`}
            onClick={() => setActiveView("checkin")}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v8" />
              <path d="M8 12h8" />
            </svg>
            Check-in
          </button>
          <button
            aria-label="Settings"
            aria-pressed={activeView === "settings"}
            className={`flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-[10px] uppercase tracking-[0.2em] ${
              activeView === "settings"
                ? "bg-stone-900 text-stone-50"
                : "text-stone-600"
            }`}
            onClick={() => setActiveView("settings")}
          >
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 6h10" />
              <path d="M18 6h2" />
              <circle cx="16" cy="6" r="2" />
              <path d="M4 12h4" />
              <path d="M12 12h8" />
              <circle cx="10" cy="12" r="2" />
              <path d="M4 18h6" />
              <path d="M14 18h6" />
              <circle cx="12" cy="18" r="2" />
            </svg>
            Settings
          </button>
        </div>
      </nav>

      {!isOnboarded && (
        <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10">
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Onboarding</p>
            <h2 className="mt-2 text-2xl font-semibold">Set up your baseline</h2>
            <p className="mt-2 text-sm text-stone-500">
              We start with your name, the life areas you want to track, and a weekly
              reminder. Everything stays on this device.
            </p>

            {onboardingStep === 0 && (
              <div className="mt-6 space-y-3">
                <label className="text-sm font-medium">Your name</label>
                <input
                  className="w-full rounded-2xl border border-stone-200 px-4 py-3 text-base"
                  placeholder="Add your name"
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                />
              </div>
            )}

            {onboardingStep === 1 && (
              <div className="mt-6 space-y-4">
                <div>
                  <label className="text-sm font-medium">Life areas (5-10)</label>
                  <p className="text-xs text-stone-500">
                    Tap suggestions or add your own. Focus on areas that matter to you.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {draftAreas.map((area) => (
                    <button
                      key={area.id}
                      className="rounded-full border border-stone-300 px-3 py-1 text-sm"
                      onClick={() => removeArea(area.id)}
                    >
                      {area.name} x
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    className="flex-1 rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    placeholder="Add a custom area"
                    value={areaInput}
                    onChange={(event) => setAreaInput(event.target.value)}
                  />
                  <button
                    className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                    onClick={() => addArea(areaInput)}
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {suggestionsAvailable.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-sm"
                      onClick={() => addArea(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-stone-500">
                  {draftAreas.length} selected. Minimum {MIN_AREAS}, maximum {MAX_AREAS}.
                </p>
              </div>
            )}

            {onboardingStep === 2 && (
              <div className="mt-6 space-y-4">
                <div>
                  <label className="text-sm font-medium">Weekly reminder</label>
                  <p className="text-xs text-stone-500">
                    We will notify you every week at the time you choose.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    className="rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    value={draftReminder.weekday}
                    onChange={(event) =>
                      setDraftReminder((prev) => ({
                        ...prev,
                        weekday: Number(event.target.value),
                      }))
                    }
                  >
                    {WEEKDAYS.map((day, index) => (
                      <option key={day} value={index}>
                        {day}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    className="rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    value={draftReminder.time}
                    onChange={(event) =>
                      setDraftReminder((prev) => ({
                        ...prev,
                        time: event.target.value,
                      }))
                    }
                  />
                </div>
                <button
                  className="rounded-2xl border border-stone-300 px-4 py-3 text-sm"
                  onClick={requestNotifications}
                >
                  {state.notificationsEnabled ? "Notifications enabled" : "Enable notifications"}
                </button>
              </div>
            )}

            <div className="mt-8 flex items-center justify-between">
              <button
                className="text-sm text-stone-500"
                onClick={() => setOnboardingStep((prev) => Math.max(prev - 1, 0))}
                disabled={onboardingStep === 0}
              >
                Back
              </button>
              {onboardingStep < 2 ? (
                <button
                  className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                  onClick={() => setOnboardingStep((prev) => prev + 1)}
                  disabled={nextOnboardingDisabled}
                >
                  Continue
                </button>
              ) : (
                <button
                  className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                  onClick={completeOnboarding}
                >
                  Start tracking
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {isOnboarded && activeView === "checkin" && (
        <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10">
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <p className="text-xs uppercase tracking-[0.3em] text-stone-400">
              Weekly check-in
            </p>
            <h2 className="mt-2 text-2xl font-semibold">
              {currentCheckInArea
                ? `How is ${currentCheckInArea.name} today?`
                : "All done"}
            </h2>
            {currentCheckInArea ? (
              <div className="mt-6 space-y-6">
                <div className="flex items-center justify-between text-sm text-stone-500">
                  <span>1</span>
                  <span>10</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={draftRatings[currentCheckInArea.id] ?? 6}
                  onChange={(event) =>
                    setDraftRatings((prev) => ({
                      ...prev,
                      [currentCheckInArea.id]: Number(event.target.value),
                    }))
                  }
                  className="w-full"
                />
                <div className="text-center text-3xl font-semibold">
                  {draftRatings[currentCheckInArea.id] ?? 6}
                </div>
                <div className="flex items-center justify-between">
                  <button
                    className="text-sm text-stone-500"
                    onClick={() => setCheckInIndex((prev) => Math.max(prev - 1, 0))}
                    disabled={checkInIndex === 0}
                  >
                    Back
                  </button>
                  <button
                    className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                    onClick={advanceCheckIn}
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                <p className="text-sm text-stone-500">
                  Great job. Save your ratings to update your dashboard.
                </p>
                <button
                  className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                  onClick={saveCheckIn}
                >
                  Save check-in
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {isOnboarded && activeView === "dashboard" && (
        <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10">
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Dashboard</p>
            <h2 className="mt-2 text-2xl font-semibold">Your happiness signals</h2>
            <p className="mt-2 text-sm text-stone-500">
              Offline-first. Everything is stored locally on this device.
            </p>
            <button
              className="mt-4 rounded-2xl border border-stone-300 px-4 py-2 text-xs uppercase tracking-[0.2em]"
              onClick={seedDemoData}
            >
              Add demo data
            </button>
            <button
              className="mt-4 rounded-2xl border border-stone-300 px-4 py-2 text-xs uppercase tracking-[0.2em]"
              onClick={resetDemoData}
            >
              Reset demo data
            </button>
          </div>

          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">All areas over time</h3>
              <span className="text-xs uppercase tracking-[0.2em] text-stone-400">
                {checkInsSorted.length} check-ins
              </span>
            </div>
            {chartData.every(({ points }) => points.length === 0) ? (
              <p className="mt-3 text-sm text-stone-500">No data yet.</p>
            ) : (
              <div className="mt-4">
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="h-28 w-full"
                >
                  {chartData.map(({ area, points }, index) => {
                    const palette = [
                      "#0c816c",
                      "#2563eb",
                      "#db2777",
                      "#f59e0b",
                      "#7c3aed",
                      "#10b981",
                      "#ea580c",
                      "#0f766e",
                      "#6366f1",
                      "#9333ea",
                    ];
                    if (hiddenAreaIds.includes(area.id)) return null;
                    if (points.length === 0) return null;
                    return (
                      <polyline
                        key={area.id}
                        fill="none"
                        stroke={palette[index % palette.length]}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={sparkline(points, checkInsSorted.length)}
                      />
                    );
                  })}
                </svg>
                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>{formatShortDate(checkInsSorted.at(-1)?.date ?? "")}</span>
                  <span>{formatShortDate(checkInsSorted[0]?.date ?? "")}</span>
                </div>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {chartData.map(({ area, points }, index) => {
                const palette = [
                  "#0c816c",
                  "#2563eb",
                  "#db2777",
                  "#f59e0b",
                  "#7c3aed",
                  "#10b981",
                  "#ea580c",
                  "#0f766e",
                  "#6366f1",
                  "#9333ea",
                ];
                const isHidden = hiddenAreaIds.includes(area.id);
                return (
                  <button
                    key={area.id}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      isHidden
                        ? "border-stone-200 bg-stone-100 text-stone-400"
                        : "border-stone-300 bg-white text-stone-900"
                    }`}
                    onClick={() => toggleArea(area.id)}
                  >
                    <span
                      className="mr-2 inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: palette[index % palette.length] }}
                    />
                    {area.name}
                    {points.length === 0 ? " (no data)" : ""}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-stone-400">
              Tap a label to hide or show an area.
            </p>
          </div>

          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Recent check-ins</h3>
              <button
                className="rounded-full border border-stone-300 px-3 py-1 text-xs uppercase tracking-[0.2em]"
                onClick={() => setActiveView("checkin")}
              >
                New check-in
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {checkInsSorted.length === 0 && (
                <p className="text-sm text-stone-500">No check-ins yet.</p>
              )}
              {checkInsSorted.map((checkIn) => (
                <div
                  key={checkIn.id}
                  className="rounded-2xl border border-stone-200 px-4 py-3"
                >
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-400">
                    {new Date(checkIn.date).toLocaleString()}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                  {checkInAreas.map((area) => (
                    <span
                      key={area.id}
                      className="rounded-full bg-stone-100 px-3 py-1 text-xs"
                    >
                        {area.name}: {checkIn.ratings[area.id] ?? "-"}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {isOnboarded && activeView === "settings" && (
        <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10">
          <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Settings</p>
            <h2 className="mt-2 text-2xl font-semibold">Tune your experience</h2>

            <div className="mt-6 space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Your name</label>
                <input
                  className="w-full rounded-2xl border border-stone-200 px-4 py-3 text-base"
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Life areas</label>
                <div className="flex flex-wrap gap-2">
                  {draftAreas.map((area) => (
                    <button
                      key={area.id}
                      className="rounded-full border border-stone-300 px-3 py-1 text-sm"
                      onClick={() => removeArea(area.id)}
                    >
                      {area.name} x
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    className="flex-1 rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    placeholder="Add an area"
                    value={areaInput}
                    onChange={(event) => setAreaInput(event.target.value)}
                  />
                  <button
                    className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                    onClick={() => addArea(areaInput)}
                  >
                    Add
                  </button>
                </div>
                <p className="text-xs text-stone-500">
                  {draftAreas.length} selected. Minimum {MIN_AREAS}, maximum {MAX_AREAS}.
                </p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Weekly reminder</label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    className="rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    value={draftReminder.weekday}
                    onChange={(event) =>
                      setDraftReminder((prev) => ({
                        ...prev,
                        weekday: Number(event.target.value),
                      }))
                    }
                  >
                    {WEEKDAYS.map((day, index) => (
                      <option key={day} value={index}>
                        {day}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    className="rounded-2xl border border-stone-200 px-4 py-3 text-base"
                    value={draftReminder.time}
                    onChange={(event) =>
                      setDraftReminder((prev) => ({
                        ...prev,
                        time: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="rounded-2xl border border-stone-300 px-4 py-3 text-sm"
                    onClick={requestNotifications}
                  >
                    {state.notificationsEnabled
                      ? "Notifications enabled"
                      : "Enable notifications"}
                  </button>
                  <button
                    className="rounded-2xl border border-stone-300 px-4 py-3 text-sm"
                    onClick={() => {
                      if (!state.profile) return;
                      downloadIcs(draftReminder, state.profile.name);
                    }}
                  >
                    Export iCal
                  </button>
                </div>
              </div>
              <button
                className="rounded-2xl bg-stone-900 px-4 py-3 text-sm text-white"
                onClick={updateProfile}
                disabled={draftAreas.length < MIN_AREAS || draftAreas.length > MAX_AREAS}
              >
                Save changes
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-red-200 bg-white p-6 shadow-sm">
            <h3 className="text-lg font-semibold text-red-500">Danger zone</h3>
            <p className="mt-2 text-sm text-stone-500">
              This clears all data stored on this device, including your check-ins.
            </p>
            <button
              className="mt-4 rounded-2xl border border-red-200 px-4 py-3 text-sm text-red-500"
              onClick={deleteData}
            >
              Delete all data
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
