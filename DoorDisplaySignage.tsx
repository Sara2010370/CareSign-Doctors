import React, { useState, useRef, useLayoutEffect, useEffect, useMemo } from "react";

import burjeelLogo from "./burjeel_logo.png";
import { FALLBACK, useCareSignDevice } from "@/lib/caresign";
import ClinicScreen, { type HospitalId } from "@/ClinicScreen";
import { DOCTORS, NO_DOCTOR, doctorPhoto } from "@/lib/doctors";
import { phaseCommand, useLedSync } from "@/lib/ledBridge";
import type { LedSignState, RoomPhase } from "@/lib/ledBridge";

export type { LedSignState, RoomPhase };

const CANVAS = { w: 1920, h: 1080 };
const SESSION_DURATION_SEC = 600; // 10 دقائق لكل مريض

const t = {
  primary: "#871C55",
  primaryDeep: "#6E0F2C",
  ink: "#1A1A1A",
  muted: "#9A9AA0",
  surface: "#FFFFFF",
  occupied: "#E0533D",
  overtime: "#B91C1C",
  available: "#34A853",
  radiusMd: 26,
  gutter: 28,
};

const GENDER = {
  male: { tintBg: "#E8F2FB", tint: "#2F80C4" },
  female: { tintBg: "#FBE9F1", tint: "#D94F8C" },
};

const L = {
  occupied: "Occupied",
  overtime: "Overtime",
  available: "Available",
  roomInfo: "ROOM INFO",
  attendingPhysician: "ATTENDING PHYSICIAN",
  patientGender: "PATIENT GENDER",
  internalMedicine: "Internal Medicine",
  noPhysician: "No Physician Assigned",
  noPatient: "No Patient",
  male: "MALE",
  female: "FEMALE",
  readyForAdmission: "Ready for admission",
  inSessionLabel: "In Session",
  overtimeNotice: "10-minute session limit reached — awaiting checkout",
};

function normalizeRoomLabel(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "0") return "ROOM";
  return trimmed;
}

function formatTimerText(remainingSec: number): { text: string; isOvertime: boolean } {
  if (remainingSec >= 0) {
    const mins = Math.ceil(remainingSec / 60);
    const secs = remainingSec % 60;
    const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");
    return {
      text: `${L.inSessionLabel} · ${mm}:${ss} (${mins}m left)`,
      isOvertime: false,
    };
  }
  const overSec = Math.abs(remainingSec);
  const overMins = Math.max(1, Math.ceil(overSec / 60));
  const mm = String(Math.floor(overSec / 60)).padStart(2, "0");
  const ss = String(overSec % 60).padStart(2, "0");
  return {
    text: `${L.overtime} +${mm}:${ss} (+${overMins}m)`,
    isOvertime: true,
  };
}

interface FigureIconProps {
  color: string;
  size?: number;
}

function FigureIcon({ color, size = 60 }: FigureIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="6" r="3.1" fill={color} />
      <path
        d="M7.2 21.5 C7.2 14.6 8.7 10.8 12 10.8 C15.3 10.8 16.8 14.6 16.8 21.5 Z"
        fill={color}
      />
    </svg>
  );
}

interface DoctorCardProps {
  active: boolean;
  accent: string;
  accentSoft: string;
  onClick: () => void;
  name: string;
  subtitle?: string;
  photo?: string;
}

function DoctorCard({ active, accent, accentSoft, onClick, name, subtitle, photo }: DoctorCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      dir="rtl"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: 236,
        padding: "8px 8px 8px 12px",
        borderRadius: 16,
        border: active ? `2px solid ${accent}` : "2px solid transparent",
        background: active ? accentSoft : "rgba(0, 0, 0, 0.05)",
        cursor: "pointer",
        textAlign: "start",
        fontFamily: "inherit",
        color: t.ink,
      }}
    >
      <span
        style={{
          width: 52,
          height: 52,
          borderRadius: 999,
          overflow: "hidden",
          background: "#E3E9EA",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#7A8386",
        }}
      >
        {photo ? (
          <img
            src={photo}
            alt=""
            style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scale(1.9)", transformOrigin: "50% 24%" }}
          />
        ) : (
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
            <path d="M3 3l18 18" />
          </svg>
        )}
      </span>
      <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.25 }}>{name}</span>
        {subtitle && (
          <span
            style={{
              fontSize: 11,
              fontWeight: 500,
              lineHeight: 1.3,
              color: t.muted,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {subtitle}
          </span>
        )}
      </span>
    </button>
  );
}

interface StatusPillProps {
  occupied: boolean;
  isOvertime: boolean;
}

function StatusPill({ occupied, isOvertime }: StatusPillProps) {
  const timerRef = useRef<any>(null);

  const startHold = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      window.location.reload();
    }, 2000);
  };

  const endHold = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const dotColor = !occupied ? t.available : isOvertime ? t.overtime : t.occupied;
  const label = !occupied ? L.available : isOvertime ? L.overtime : L.occupied;

  return (
    <span
      onMouseDown={startHold}
      onMouseUp={endHold}
      onMouseLeave={endHold}
      onTouchStart={startHold}
      onTouchEnd={endHold}
      style={{
        display: "inline-flex",
        alignItems: "center",
        background: t.surface,
        color: isOvertime ? t.overtime : t.ink,
        fontSize: 30,
        fontWeight: 700,
        padding: "14px 34px",
        borderRadius: 999,
        cursor: "pointer",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
      title="Hold to refresh screen"
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 999,
          background: dotColor,
          marginRight: 14,
        }}
      />
      {label}
    </span>
  );
}

interface EyebrowProps {
  children: React.ReactNode;
}

function Eyebrow({ children }: EyebrowProps) {
  return (
    <div
      style={{
        fontSize: 24,
        fontWeight: 700,
        letterSpacing: 3,
        color: t.muted,
        textTransform: "uppercase",
      }}
    >
      {children}
    </div>
  );
}

function Accent() {
  return <div style={{ height: 4, width: 72, background: t.primary, borderRadius: 4 }} />;
}

interface PanelProps {
  children: React.ReactNode;
  style?: React.CSSProperties;
}

function Panel({ children, style }: PanelProps) {
  return (
    <div style={{ background: t.surface, borderRadius: t.radiusMd, padding: 56, ...style }}>
      {children}
    </div>
  );
}

interface RoomInfoPanelProps {
  room: string;
  roomType: string;
  onRoomChange?: (newRoom: string) => void;
  occupied: boolean;
  showStatus: boolean;
  remainingSec: number;
}

function RoomInfoPanel({ room: initialRoom, roomType, onRoomChange, occupied, showStatus, remainingSec }: RoomInfoPanelProps) {
  const [room, setRoom] = useState(normalizeRoomLabel(initialRoom));
  const [isEditing, setIsEditing] = useState(false);
  const [editVal, setEditVal] = useState(normalizeRoomLabel(initialRoom));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const normalized = normalizeRoomLabel(initialRoom);
    setRoom(normalized);
    setEditVal(normalized);
  }, [initialRoom]);

  useLayoutEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const commitRoom = (val: string) => {
    const normalized = normalizeRoomLabel(val);
    setRoom(normalized);
    setEditVal(normalized);
    setIsEditing(false);
    onRoomChange?.(normalized);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commitRoom(editVal);
    } else if (e.key === "Escape") {
      setEditVal(room);
      setIsEditing(false);
    }
  };

  const timerInfo = formatTimerText(remainingSec);

  return (
    <Panel style={{ display: "flex", flexDirection: "column", height: "100%", boxSizing: "border-box" }}>
      <Eyebrow>{L.roomInfo}</Eyebrow>
      <div style={{ marginTop: 32 }}><Accent /></div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editVal}
            onChange={(e) => setEditVal(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => commitRoom(editVal)}
            style={{
              fontSize: 140,
              fontWeight: 800,
              color: t.primary,
              width: "80%",
              textAlign: "center",
              border: `2px solid ${t.primary}`,
              borderRadius: 8,
              outline: "none",
              background: "#FFF",
              padding: 0,
              lineHeight: 1,
            }}
          />
        ) : (
          <div
            onDoubleClick={() => setIsEditing(true)}
            onTouchEnd={(e) => {
              const now = Date.now();
              const lastTap = (e.currentTarget as any).lastTap || 0;
              if (now - lastTap < 300) setIsEditing(true);
              (e.currentTarget as any).lastTap = now;
            }}
            style={{ fontSize: 190, fontWeight: 800, color: t.primary, lineHeight: 1, cursor: "pointer" }}
            title="Double click or double tap to edit"
          >
            {room}
          </div>
        )}
        <div style={{ fontSize: 86, fontWeight: 700, color: t.ink, marginTop: 28, lineHeight: 1.05 }}>
          {roomType || "Consultation Room"}
        </div>
      </div>

      {showStatus && occupied && (
        <div
          style={{
            width: "100%",
            background: timerInfo.isOvertime ? "rgba(185, 28, 28, 0.12)" : "rgba(135, 28, 85, 0.08)",
            color: timerInfo.isOvertime ? t.overtime : t.primary,
            fontSize: 38,
            fontWeight: 800,
            padding: "22px 24px",
            borderRadius: 16,
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            boxSizing: "border-box",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: 999,
                background: timerInfo.isOvertime ? t.overtime : t.primary,
              }}
            />
            <span>{timerInfo.text}</span>
          </div>
          {timerInfo.isOvertime && (
            <span style={{ fontSize: 22, fontWeight: 600 }}>{L.overtimeNotice}</span>
          )}
        </div>
      )}
    </Panel>
  );
}

interface Physician {
  name: string;
  specialty: string;
  photo?: string;
}

interface PhysicianRowProps {
  physician: Physician | null;
}

function PhysicianRow({ physician }: PhysicianRowProps) {
  if (!physician) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 150 }}>
        <span style={{ color: t.muted, fontSize: 34 }}>{L.noPhysician}</span>
      </div>
    );
  }
  const initials = physician.name
    .replace(/^Dr\.?\s*/i, "")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      {physician.photo ? (
        <img src={physician.photo} alt="" style={{ width: 150, height: 150, borderRadius: 999, objectFit: "cover" }} />
      ) : (
        <div
          style={{
            width: 150, height: 150, borderRadius: 999,
            background: "#FBE9F1", color: t.primary,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 700, fontSize: 48,
          }}
        >
          {initials}
        </div>
      )}
      <div style={{ marginLeft: 36 }}>
        <div style={{ fontSize: 48, fontWeight: 700, color: t.ink, lineHeight: 1.1 }}>{physician.name}</div>
        <div style={{ fontSize: 32, color: t.primary, marginTop: 10 }}>{physician.specialty}</div>
      </div>
    </div>
  );
}

interface GenderStripProps {
  gender: "male" | "female" | null;
}

function GenderStrip({ gender }: GenderStripProps) {
  if (!gender) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 110 }}>
        <span style={{ color: t.muted, fontSize: 32 }}>{L.noPatient}</span>
      </div>
    );
  }
  const g = GENDER[gender];
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      <div
        style={{
          width: 110, height: 110, borderRadius: 999, background: g.tintBg,
          display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        <FigureIcon color={g.tint} size={60} />
      </div>
      <div style={{ marginLeft: 28 }}>
        <Eyebrow>{L.patientGender}</Eyebrow>
        <div style={{ fontSize: 44, fontWeight: 700, color: t.ink, marginTop: 6 }}>
          {gender === "male" ? L.male : L.female}
        </div>
      </div>
    </div>
  );
}

interface GenderPanelLargeProps {
  gender: "male" | "female" | null;
  brandColor?: boolean;
}

function GenderPanelLarge({ gender, brandColor }: GenderPanelLargeProps) {
  return (
    <Panel style={{ display: "flex", flexDirection: "column" }}>
      <Eyebrow>{L.patientGender}</Eyebrow>
      <div style={{ marginTop: 28 }}><Accent /></div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        {gender ? (
          <>
            <div
              style={{
                width: 300, height: 300, borderRadius: 999,
                background: brandColor ? "#FBE9F1" : GENDER[gender].tintBg,
                display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >
              <FigureIcon color={brandColor ? t.primary : GENDER[gender].tint} size={170} />
            </div>
            <div style={{ fontSize: 60, fontWeight: 700, color: t.ink, letterSpacing: 2, marginTop: 40 }}>
              {gender === "male" ? L.male : L.female}
            </div>
          </>
        ) : (
          <span style={{ color: t.muted, fontSize: 40 }}>{L.noPatient}</span>
        )}
      </div>
    </Panel>
  );
}

interface CheckIconProps {
  color: string;
  size?: number;
}

function CheckIcon({ color, size = 170 }: CheckIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function AvailablePanel() {
  return (
    <Panel style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          width: 320, height: 320, borderRadius: 999, background: "#E6F4EA",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        <CheckIcon color={t.available} size={180} />
      </div>
      <div style={{ textAlign: "center", marginTop: 48 }}>
        <div style={{ fontSize: 64, fontWeight: 800, color: t.ink, letterSpacing: 2, textTransform: "uppercase" }}>
          {L.available}
        </div>
        <div style={{ fontSize: 30, color: t.muted, marginTop: 14 }}>{L.readyForAdmission}</div>
      </div>
    </Panel>
  );
}

interface DoorDisplayProps {
  variant: "doctor" | "gender";
  occupied: boolean;
  gender: "male" | "female" | null;
  physician: Physician | null;
  brandColor?: boolean;
  onLogoClick?: () => void;
  room?: string;
  roomType?: string;
  onRoomChange?: (newRoom: string) => void;
  showStatus: boolean;
  remainingSec: number;
  isOvertime: boolean;
}

export function DoorDisplay({
  variant,
  occupied,
  gender,
  physician,
  brandColor = false,
  onLogoClick,
  room = FALLBACK.room,
  roomType = FALLBACK.roomType,
  onRoomChange,
  showStatus,
  remainingSec,
  isOvertime,
}: DoorDisplayProps) {
  const safeGender = occupied ? gender : null;
  const safePhysician = occupied ? physician : null;

  return (
    <div
      style={{
        width: CANVAS.w,
        height: CANVAS.h,
        background: t.primary,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div
        style={{
          height: 150,
          flex: "0 0 150px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 56px",
        }}
      >
        <div
          onClick={onLogoClick}
          style={{
            display: "flex",
            alignItems: "center",
            cursor: "pointer",
            userSelect: "none",
            transition: "opacity 0.2s ease",
          }}
          title="Click to toggle controls"
        >
          <img
            src={burjeelLogo}
            alt="Burjeel Logo"
            style={{
              height: 80,
              objectFit: "contain",
            }}
          />
        </div>
        <StatusPill occupied={occupied} isOvertime={isOvertime} />
      </div>

      <div
        style={{
          flex: 1,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gridGap: t.gutter,
          padding: t.gutter,
          paddingTop: 0,
        }}
      >
        <RoomInfoPanel
          room={room}
          roomType={roomType}
          onRoomChange={onRoomChange}
          occupied={occupied}
          showStatus={showStatus}
          remainingSec={remainingSec}
        />

        {!occupied ? (
          <AvailablePanel />
        ) : variant === "doctor" ? (
          <div style={{ display: "flex", flexDirection: "column" }}>
            <Panel style={{ flex: 1 }}>
              <Eyebrow>{L.attendingPhysician}</Eyebrow>
              <div style={{ marginTop: 44 }}>
                <PhysicianRow physician={safePhysician} />
              </div>
            </Panel>
            <Panel style={{ paddingTop: 40, paddingBottom: 40, marginTop: t.gutter }}>
              <GenderStrip gender={safeGender} />
            </Panel>
          </div>
        ) : (
          <GenderPanelLarge gender={safeGender} brandColor={brandColor} />
        )}
      </div>
    </div>
  );
}

interface SignageStageProps {
  children: React.ReactNode;
}

export function SignageStage({ children }: SignageStageProps) {
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const update = () => {
      let parentWidth = window.innerWidth;
      let parentHeight = window.innerHeight;

      if (window.visualViewport) {
        if (window.visualViewport.width > 0) parentWidth = window.visualViewport.width;
        if (window.visualViewport.height > 0) parentHeight = window.visualViewport.height;
      }

      const scaleX = parentWidth / CANVAS.w;
      const scaleY = parentHeight / CANVAS.h;
      setScale(Math.min(scaleX, scaleY));
    };

    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        background: t.primary,
        overflow: "hidden",
        zIndex: 1,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          width: CANVAS.w,
          height: CANVAS.h,
          transform: `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: "center center",
          flexShrink: 0,
        }}
      >
        {children}
      </div>
    </div>
  );
}

interface BtnProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

interface LblProps {
  children: React.ReactNode;
}

export default function App() {
  const isLive =
    window.location.hostname === "caresign.careinn.com" ||
    window.location.pathname === "/live" ||
    window.location.search.includes("live");

  const liveData = useCareSignDevice();

  const [isOverridden, setIsOverridden] = useState(false);
  const [variant, setVariant] = useState<"doctor" | "gender">("doctor");
  const [occupied, setOccupied] = useState(false);
  const [gender, setGender] = useState<"male" | "female">("male");
  const [showStatus, setShowStatus] = useState(true);
  const [showControls, setShowControls] = useState(false);

  // عدّاد الجلسة (10 دقائق = 600 ثانية؛ سالب = تجاوز الوقت)
  const [sessionEndMs, setSessionEndMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [hospital, setHospital] = useState<HospitalId>("burjeel");
  const [doctorId, setDoctorId] = useState<string>(DOCTORS[0].id);
  const selectedDoctor = DOCTORS.find((d) => d.id === doctorId) ?? null;
  const [queueOk, setQueueOk] = useState(true);

  const [room, setRoom] = useState(normalizeRoomLabel(FALLBACK.room));
  const [roomType, setRoomType] = useState(FALLBACK.roomType);
  const [physician, setPhysician] = useState<Physician | null>(FALLBACK.physician);

  const isClinicHospital = hospital === "dallah" || hospital === "fakeeh-riyadh";

  const startSession = () => {
    setOccupied(true);
    setSessionEndMs(Date.now() + SESSION_DURATION_SEC * 1000);
    setNowMs(Date.now());
    setIsOverridden(true);
  };

  const endSession = () => {
    setOccupied(false);
    setSessionEndMs(null);
    setIsOverridden(true);
  };

  const extendSession = (extraMinutes = 5) => {
    const base = sessionEndMs && sessionEndMs > Date.now() ? sessionEndMs : Date.now();
    setOccupied(true);
    setSessionEndMs(base + extraMinutes * 60 * 1000);
    setIsOverridden(true);
  };

  useEffect(() => {
    if (isLive && !isOverridden && liveData) {
      setRoom(normalizeRoomLabel(liveData.room));
      setRoomType(liveData.roomType);
      setOccupied(liveData.occupied);
      if (liveData.occupied) {
        setSessionEndMs((prev) => prev ?? Date.now() + SESSION_DURATION_SEC * 1000);
      } else {
        setSessionEndMs(null);
      }
      if (liveData.gender) setGender(liveData.gender);
      setPhysician(liveData.physician);
    }
  }, [liveData, isLive, isOverridden]);

  useEffect(() => {
    if (!occupied) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [occupied]);

  const remainingSec = occupied && sessionEndMs ? Math.floor((sessionEndMs - nowMs) / 1000) : 0;
  const isOvertime = occupied && sessionEndMs !== null && remainingSec < 0;
  const roomPhase: RoomPhase = !occupied ? "VACANT" : isOvertime ? "OVERTIME" : "IN_SESSION";

  // Door screen (Burjeel) only; clinic screens are driven by ClinicScreen itself
  const ledCmd = useMemo(
    () => (isClinicHospital ? null : phaseCommand(roomPhase)),
    [isClinicHospital, roomPhase]
  );
  useLedSync(ledCmd);

  const accent =
    hospital === "fakeeh-riyadh"
      ? "#D10044"
      : hospital === "dallah"
        ? "#00C4D3"
        : t.primary;

  const accentSoft =
    hospital === "fakeeh-riyadh"
      ? "rgba(0, 138, 171, 0.10)"
      : hospital === "dallah"
        ? "rgba(0, 196, 211, 0.12)"
        : "rgba(135, 28, 85, 0.08)";

  const accentShadow =
    hospital === "fakeeh-riyadh"
      ? "rgba(209, 0, 68, 0.30)"
      : hospital === "dallah"
        ? "rgba(0, 196, 211, 0.35)"
        : "rgba(135, 28, 85, 0.3)";

  const Btn = ({ active, onClick, children }: BtnProps) => (
    <button
      onClick={onClick}
      style={{
        padding: "8px 16px",
        borderRadius: 999,
        border: "none",
        background: active ? accent : "rgba(0, 0, 0, 0.05)",
        color: active ? "#FFF" : t.ink,
        fontSize: 13,
        fontWeight: 600,
        cursor: "pointer",
        transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
        boxShadow: active ? `0 4px 10px ${accentShadow}` : "none",
      }}
    >
      {children}
    </button>
  );

  const Lbl = ({ children }: LblProps) => (
    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.6, color: t.muted, textTransform: "uppercase", marginBottom: 4 }}>
      {children}
    </div>
  );

  return (
    <>
      <style>{`
        @keyframes slideDown {
          from { transform: translateY(-100%); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>

      {showControls && (
        <>
          <div
            onClick={() => setShowControls(false)}
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              height: "100vh",
              background: "rgba(0, 0, 0, 0.5)",
              backdropFilter: "blur(6px)",
              WebkitBackdropFilter: "blur(6px)",
              zIndex: 99,
              cursor: "pointer",
              animation: "fadeIn 0.2s ease",
            }}
          />

          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              zIndex: 100,
              background: "rgba(255, 255, 255, 0.9)",
              backdropFilter: "blur(20px)",
              WebkitBackdropFilter: "blur(20px)",
              borderBottom: "1px solid rgba(0, 0, 0, 0.08)",
              boxShadow: "0 20px 40px rgba(0, 0, 0, 0.15)",
              padding: "28px 56px",
              display: "flex",
              justifyContent: "center",
              animation: "slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          >
            <div style={{ width: "100%", maxWidth: 1200, display: "flex", flexWrap: "wrap", gap: 32, alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 32 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <Lbl>Hospital</Lbl>
                  <div style={{ display: "flex", gap: 8 }}>
                    <Btn active={hospital === "burjeel"} onClick={() => setHospital("burjeel")}>Burjeel</Btn>
                    <Btn active={hospital === "dallah"} onClick={() => setHospital("dallah")}>Dallah</Btn>
                    <Btn active={hospital === "fakeeh-riyadh"} onClick={() => setHospital("fakeeh-riyadh")}>Fakeeh Riyadh</Btn>
                  </div>
                </div>

                {hospital === "burjeel" ? (
                  <>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <Lbl>Layout</Lbl>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Btn active={variant === "doctor"} onClick={() => { setVariant("doctor"); setIsOverridden(true); }}>Option 1 · Doctor</Btn>
                        <Btn active={variant === "gender"} onClick={() => { setVariant("gender"); setIsOverridden(true); }}>Option 2 · Gender</Btn>
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <Lbl>Session (10m)</Lbl>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <Btn active={occupied && !isOvertime} onClick={startSession}>Start 10m</Btn>
                        <Btn active={!occupied} onClick={endSession}>End / Available</Btn>
                        {occupied && (
                          <Btn active={isOvertime} onClick={() => extendSession(5)}>Extend +5m</Btn>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 6, opacity: occupied ? 1 : 0.4, pointerEvents: occupied ? "auto" : "none" }}>
                      <Lbl>Patient gender</Lbl>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Btn active={gender === "male"} onClick={() => { setGender("male"); setIsOverridden(true); }}>Male</Btn>
                        <Btn active={gender === "female"} onClick={() => { setGender("female"); setIsOverridden(true); }}>Female</Btn>
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <Lbl>Status under Room Type</Lbl>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Btn active={showStatus} onClick={() => { setShowStatus(true); setIsOverridden(true); }}>Show</Btn>
                        <Btn active={!showStatus} onClick={() => { setShowStatus(false); setIsOverridden(true); }}>Hide</Btn>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <Lbl>Doctor</Lbl>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                        {DOCTORS.map((d) => (
                          <DoctorCard
                            key={d.id}
                            accent={accent}
                            accentSoft={accentSoft}
                            active={doctorId === d.id}
                            onClick={() => setDoctorId(d.id)}
                            name={d.name}
                            subtitle={d.specialty}
                            photo={doctorPhoto(d)}
                          />
                        ))}
                        <DoctorCard
                          accent={accent}
                          accentSoft={accentSoft}
                          active={doctorId === NO_DOCTOR}
                          onClick={() => setDoctorId(NO_DOCTOR)}
                          name="No doctor"
                          subtitle="Not in the clinic"
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <Lbl>Queue</Lbl>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Btn active={queueOk} onClick={() => setQueueOk(true)}>Working</Btn>
                        <Btn active={!queueOk} onClick={() => setQueueOk(false)}>Stuck</Btn>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8 }}>
                <button
                  onClick={() => setShowControls(false)}
                  style={{
                    padding: "12px 28px",
                    borderRadius: 999,
                    background: accent,
                    color: "#FFF",
                    border: "none",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: "pointer",
                    boxShadow: `0 4px 14px ${accentShadow}`,
                    transition: "transform 0.1s ease",
                  }}
                  onMouseDown={(e) => (e.currentTarget.style.transform = "scale(0.95)")}
                  onMouseUp={(e) => (e.currentTarget.style.transform = "scale(1)")}
                >
                  Apply & Close
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {isClinicHospital ? (
        <ClinicScreen
          doctor={selectedDoctor}
          queueOk={queueOk}
          hospital={hospital}
          onLogoClick={() => setShowControls((v) => !v)}
        />
      ) : (
        <SignageStage>
          <DoorDisplay
            variant={variant}
            occupied={occupied}
            gender={gender}
            physician={physician}
            brandColor={isOverridden}
            room={room}
            roomType={roomType}
            onRoomChange={(newRoom) => {
              setRoom(normalizeRoomLabel(newRoom));
              setIsOverridden(true);
            }}
            showStatus={showStatus}
            remainingSec={remainingSec}
            isOvertime={isOvertime}
            onLogoClick={() => setShowControls((v) => !v)}
          />
        </SignageStage>
      )}
    </>
  );
}
