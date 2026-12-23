import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import "./clinic-fonts.css";
import dallahLogo from "./assets/dallah_logo.png";
import fakeehLogo from "./assets/fakeeh_riyadh_logo.png";
import corridor from "./assets/clinic_corridor.jpg";
import { doctorPhoto, type Doctor } from "./lib/doctors";
import { phaseCommand, queueCommand, useLedSync } from "./lib/ledBridge";

export const CLINIC = {
  clinicName: "عيادة 3",
  clinicNameEn: "Clinic 3",
  patientLabel: "رقم المريض الحالي",
  patientLabelEn: "Current Patient Number",
  patientNo: "27",
  noPatient: "لا يوجد مريض حالياً",
  noPatientEn: "No Patient Currently",
  readyText: "الغرفة متاحة — جاهزة للدخول",
  readyTextEn: "Ready for admission",
  noDoctor: "لا يوجد طبيب في العيادة حالياً",
  noDoctorEn: "No doctor in the clinic at the moment",
  queueDown: "الطابور غير متاح مؤقتاً",
  queueDownEn: "Queue temporarily unavailable",
  inSessionAr: "الغرفة متاحة جاهزة للدخول",
  overtimeAr: "تجاوز الوقت المحدد",
  overtimeEn: "10-minute session limit reached — awaiting checkout",
};

const CALL_HOLD_MS = 2 * 60 * 1000; // 2 minutes before compact mode
const BLINK_DURATION_MS = 3200; // ~4 smooth blinks then holds steady
const SESSION_DURATION_MS = 10 * 60 * 1000; // 10 minutes per patient

export type HospitalId = "dallah" | "burjeel" | "fakeeh-riyadh";
type RoomLedState = "VACANT" | "IN_SESSION" | "OVERTIME";

export interface HospitalTheme {
  id: HospitalId;
  nameAr: string;
  nameEn: string;
  primary: string;
  accent: string;
  logo: string;
}

export const HOSPITAL_THEMES: Record<HospitalId, HospitalTheme> = {
  dallah: {
    id: "dallah",
    nameAr: "مستشفيات دلة",
    nameEn: "Dallah Hospitals",
    primary: "#00C4D3",
    accent: "#4A4E4F",
    logo: dallahLogo,
  },
  burjeel: {
    id: "burjeel",
    nameAr: "برجيل الطبية",
    nameEn: "Burjeel Medical",
    primary: "#008AAB",
    accent: "#1F3A52",
    logo: dallahLogo,
  },
  "fakeeh-riyadh": {
    id: "fakeeh-riyadh",
    nameAr: "مستشفيات فقيه • الرياض",
    nameEn: "Dr. Soliman Fakeeh Hospital • Riyadh",
    primary: "#D10044",
    accent: "#008AAB",
    logo: fakeehLogo,
  },
};

const c = {
  number: "#00C4D3",
  ink: "#4A4E4F",
  muted: "#5A6264",
  muted2: "#6B7477",
  page: "#FFFFFF",
  overtime: "#B91C1C",
};

const NUMBER_SIZE = 340;
const COMPACT_NUMBER_SIZE = 148;

const AR_FONT = "'IBM Plex Sans Arabic', 'Tajawal', 'Segoe UI', Tahoma, system-ui, sans-serif";
const EN_FONT = "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif";

function normalizePatientNumber(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "0" || trimmed === "--") return "";
  return trimmed;
}

function formatSessionClock(remainingMs: number): { label: string; isOvertime: boolean } {
  if (remainingMs >= 0) {
    return {
      label: `الغرفة متاحة جاهزة للدخول`,
      isOvertime: false,
    };
  }
  const overSec = Math.floor(Math.abs(remainingMs) / 1000);
  const mm = String(Math.floor(overSec / 60)).padStart(2, "0");
  const ss = String(overSec % 60).padStart(2, "0");
  return {
    label: `${CLINIC.overtimeAr} +${mm}:${ss}`,
    isOvertime: true,
  };
}

function useScale(): number {
  const calc = () => {
    const w = window.visualViewport?.width || window.innerWidth;
    const h = window.visualViewport?.height || window.innerHeight;
    return Math.min(w / 1920, h / 1080);
  };
  const [scale, setScale] = useState(calc);
  useLayoutEffect(() => {
    const update = () => setScale(calc());
    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);
  return scale;
}

function En({
  children,
  size,
  weight = 500,
  color = c.muted2,
  align = "right",
}: {
  children: React.ReactNode;
  size: number;
  weight?: number;
  color?: string;
  align?: "left" | "right" | "center";
}) {
  return (
    <div
      dir="ltr"
      style={{
        fontFamily: EN_FONT,
        fontSize: size,
        fontWeight: weight,
        color,
        textAlign: align,
        lineHeight: 1.3,
        letterSpacing: "0.01em",
      }}
    >
      {children}
    </div>
  );
}

interface PatientNumberProps {
  value: string;
  onChange: (v: string) => void;
  p: (n: number) => number;
  fit: number;
  baseSize?: number;
  blinking?: boolean;
  brandNumberColor?: string;
}

function PatientNumber({
  value,
  onChange,
  p,
  fit,
  baseSize = NUMBER_SIZE,
  blinking = false,
  brandNumberColor = c.number,
}: PatientNumberProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastTap = useRef(0);

  useEffect(() => setDraft(value), [value]);
  useLayoutEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    onChange(normalizePatientNumber(draft));
  };

  const common: React.CSSProperties = {
    fontSize: p(baseSize * fit),
    fontWeight: 700,
    lineHeight: 0.86,
    color: brandNumberColor,
    fontFamily: EN_FONT,
    transition: "font-size 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        value={draft}
        inputMode="text"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        placeholder="0 = فارغ"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        style={{
          ...common,
          width: p(baseSize === NUMBER_SIZE ? 640 : 300),
          textAlign: "center",
          border: "none",
          outline: `${p(4)}px solid ${c.number}`,
          background: "transparent",
          padding: 0,
        }}
      />
    );
  }

  return (
    <div
      className={blinking ? "clinic-number-blink" : undefined}
      style={{ ...common, cursor: "pointer", userSelect: "none", WebkitUserSelect: "none" }}
      onDoubleClick={() => setEditing(true)}
      onTouchEnd={() => {
        const now = Date.now();
        if (now - lastTap.current < 300) setEditing(true);
        lastTap.current = now;
      }}
      title="Double click or double tap to edit (0 = no patient)"
    >
      {value || "--"}
    </div>
  );
}

interface ClinicScreenProps {
  doctor: Doctor | null;
  queueOk?: boolean;
  patientNo?: string;
  hospital?: HospitalId;
  onLogoClick?: () => void;
}

type DisplayMode = "no-patient" | "calling" | "compact";

export default function ClinicScreen({
  doctor,
  queueOk = true,
  patientNo: externalPatientNo,
  hospital = "dallah",
  onLogoClick,
}: ClinicScreenProps) {
  const activeTheme = HOSPITAL_THEMES[hospital] ?? HOSPITAL_THEMES.dallah;
  const brandNumberColor = activeTheme.primary;
  const brandAccentColor = activeTheme.accent;

  const [internalPatientNo, setInternalPatientNo] = useState(
    normalizePatientNumber(externalPatientNo ?? CLINIC.patientNo)
  );
  const lastExternalRef = useRef<string | undefined>(externalPatientNo);

  useEffect(() => {
    if (externalPatientNo !== undefined && externalPatientNo !== lastExternalRef.current) {
      lastExternalRef.current = externalPatientNo;
      setInternalPatientNo(normalizePatientNumber(externalPatientNo));
    }
  }, [externalPatientNo]);

  const patientNo = normalizePatientNumber(internalPatientNo);
  const hasPatient = patientNo !== "";

  const [mode, setMode] = useState<DisplayMode>(hasPatient ? "calling" : "no-patient");
  const [isBlinking, setIsBlinking] = useState(false);
  const [sessionEndMs, setSessionEndMs] = useState<number | null>(
    hasPatient ? Date.now() + SESSION_DURATION_MS : null
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const prevPatientRef = useRef<string>(patientNo);
  const holdTimerRef = useRef<number | null>(null);
  const blinkTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (blinkTimerRef.current !== null) {
      window.clearTimeout(blinkTimerRef.current);
      blinkTimerRef.current = null;
    }
  };

  const startHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = window.setTimeout(() => {
      setMode("compact");
    }, CALL_HOLD_MS);
  };

  useEffect(() => {
    if (!hasPatient) {
      clearTimers();
      setIsBlinking(false);
      setSessionEndMs(null);
      setMode("no-patient");
      prevPatientRef.current = "";
      return;
    }

    if (patientNo !== prevPatientRef.current) {
      prevPatientRef.current = patientNo;
      clearTimers();
      setSessionEndMs(Date.now() + SESSION_DURATION_MS);
      setNowMs(Date.now());
      setMode("calling");
      setIsBlinking(true);

      blinkTimerRef.current = window.setTimeout(() => {
        setIsBlinking(false);
      }, BLINK_DURATION_MS);

      startHoldTimer();
    } else if (mode === "no-patient") {
      setSessionEndMs((prev) => prev ?? Date.now() + SESSION_DURATION_MS);
      setMode("calling");
      startHoldTimer();
    }

    return undefined;
  }, [patientNo, hasPatient]);

  useEffect(() => {
    if (hasPatient && mode === "calling" && holdTimerRef.current === null) {
      startHoldTimer();
    }
    return () => clearTimers();
  }, []);

  useEffect(() => {
    if (!hasPatient || !sessionEndMs) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasPatient, sessionEndMs]);

  const remainingMs = hasPatient && sessionEndMs ? sessionEndMs - nowMs : 0;
  const sessionClock = formatSessionClock(remainingMs);
  const nextLedState: RoomLedState = !hasPatient
    ? "VACANT"
    : sessionClock.isOvertime
      ? "OVERTIME"
      : "IN_SESSION";

  // Single LED owner for clinic screens: queue down -> "Stuck", otherwise room phase (overtime = orange).
  // Colours use the 0–255 contract; LedBridge.java scales to the hardware's 0–15.
  const ledCmd = useMemo(
    () =>
      !queueOk
        ? queueCommand("Stuck")
        : phaseCommand(nextLedState, { overtimeRgb: [255, 119, 0], blinkTimes: 4 }),
    [queueOk, nextLedState]
  );
  useLedSync(ledCmd);

  const scale = useScale();
  const p = (n: number) => Math.round(n * scale);

  const colRef = useRef<HTMLDivElement>(null);
  const patientRef = useRef<HTMLDivElement>(null);
  const fitKey = `${doctor?.id ?? "none"}|${scale}|${queueOk}|${mode}`;
  const [fitState, setFitState] = useState({ key: fitKey, fit: 1 });
  const fit = fitState.key === fitKey ? fitState.fit : 1;
  useLayoutEffect(() => {
    const el = colRef.current;
    const patientEl = patientRef.current;
    if (!el || !patientEl || mode !== "calling") return;
    const cs = getComputedStyle(el);
    const inner = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const title = el.children[0] as HTMLElement;
    const used = title.offsetHeight + patientEl.offsetHeight + p(24);
    if (used > inner && fit > 0.55) {
      setFitState({ key: fitKey, fit: Math.max(0.55, fit - 0.05) });
    }
  }, [fitKey, fit, mode]);

  const longText = !!doctor && doctor.specialty.length > 60;
  const isCalling = mode === "calling" && hasPatient;

  const root: React.CSSProperties = {
    position: "fixed",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
    display: "flex",
    overflow: "hidden",
    background: c.page,
    color: brandAccentColor,
    fontFamily: AR_FONT,
    WebkitFontSmoothing: "antialiased",
    textRendering: "optimizeLegibility",
  };

  const styles = (
    <style>{`
      @keyframes clinicNumberBlink {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.2; transform: scale(0.96); }
      }
      .clinic-number-blink {
        animation: clinicNumberBlink 0.78s ease-in-out 4;
      }
      @keyframes doctorSwitchFadeSlide {
        0% {
          opacity: 0;
          transform: translateY(10px);
        }
        100% {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .doctor-switch-anim {
        animation: doctorSwitchFadeSlide 450ms ease-in-out both;
        will-change: opacity, transform;
      }
      .clinic-anim {
        transition:
          transform 450ms ease-in-out,
          left 450ms ease-in-out,
          right 450ms ease-in-out,
          top 450ms ease-in-out,
          width 450ms ease-in-out,
          height 450ms ease-in-out,
          opacity 450ms ease-in-out;
        will-change: transform, left, right, width, height, opacity;
      }
    `}</style>
  );

  const background = (
    <img
      src={corridor}
      alt=""
      aria-hidden="true"
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.22 }}
    />
  );

  const logo = (margin: string) => (
    <img
      src={activeTheme.logo}
      alt={activeTheme.nameEn}
      onClick={onLogoClick}
      title="Tap the logo for settings"
      style={{ height: p(108), width: "auto", display: "block", margin, cursor: "pointer", userSelect: "none" }}
    />
  );

  const clinicTitle = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: p(2) }}>
      <div style={{ fontSize: p(72), fontWeight: 600, lineHeight: 1.25 }}>{CLINIC.clinicName}</div>
      <En size={p(36)} align="center">{CLINIC.clinicNameEn}</En>
    </div>
  );

  if (!doctor) {
    return (
      <div dir="rtl" style={{ ...root, flexDirection: "column" }}>
        {styles}
        {background}
        <div
          style={{
            position: "relative",
            height: p(228),
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            padding: `${p(64)}px ${p(96)}px 0`,
            boxSizing: "border-box",
            background: "transparent",
          }}
        >
          {logo("0")}
          {clinicTitle}
        </div>
        <div
          style={{
            position: "relative",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: p(16),
            padding: `0 ${p(96)}px ${p(96)}px`,
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: p(100), fontWeight: 600, lineHeight: 1.3 }}>{CLINIC.noDoctor}</div>
          <En size={p(50)} align="center">{CLINIC.noDoctorEn}</En>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" style={{ ...root, flexDirection: "column" }}>
      {styles}
      {background}

      <div
        dir="rtl"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          left: 0,
          height: p(210),
          padding: `${p(56)}px ${p(96)}px 0`,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          background: "transparent",
          border: "none",
          pointerEvents: "none",
          zIndex: 3,
        }}
      >
        <div style={{ pointerEvents: "auto", flexShrink: 0 }}>{logo("0")}</div>
        <div style={{ pointerEvents: "auto", flexShrink: 0 }}>{clinicTitle}</div>
      </div>

      <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
        <img
          key={`photo-${doctor.id}`}
          className="clinic-anim doctor-switch-anim"
          src={doctorPhoto(doctor)}
          alt={doctor.name}
          style={{
            position: "absolute",
            bottom: 0,
            right: isCalling ? p(120) : p(320),
            width: p(isCalling ? 610 : 690),
            height: p(isCalling ? 640 : 710),
            objectPosition: "center top",
            objectFit: "cover",
            display: "block",
            pointerEvents: "none",
            zIndex: 1,
          }}
        />

        <div
          ref={colRef}
          style={{
            position: "relative",
            flex: 1,
            minWidth: 0,
            height: "100%",
            zIndex: 2,
          }}
        >
          <div
            ref={patientRef}
            className="clinic-anim"
            style={{
              position: "absolute",
              left: isCalling ? "50%" : "36%",
              top: isCalling ? "56%" : "52%",
              transform: "translate(-50%, -50%)",
              width: p(isCalling ? 780 : 450),
              height: p(isCalling ? 520 : 280),
              boxSizing: "border-box",
              background: "transparent",
              border: "none",
              boxShadow: "none",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
            }}
          >
            {!hasPatient ? (
              <div
                onDoubleClick={() => setInternalPatientNo("28")}
                title="Double click to start a patient session"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  gap: p(8),
                  padding: `${p(22)}px ${p(44)}px`,
                  borderRadius: p(22),
                  background: "rgba(255,255,255,0.92)",
                  border: "1px solid #E5E9EA",
                  boxShadow: `0 ${p(6)}px ${p(22)}px rgba(74,78,79,0.06)`,
                  cursor: "pointer",
                }}
              >
                <div style={{ fontSize: p(46), fontWeight: 700, color: brandAccentColor, lineHeight: 1.2 }}>
                  {CLINIC.noPatient}
                </div>
                <En size={p(26)} weight={500} color={c.muted} align="center">
                  {CLINIC.noPatientEn}
                </En>
                <div style={{ fontSize: p(28), fontWeight: 600, color: "#1E8E5A", marginTop: p(6) }}>
                  {CLINIC.readyText}
                </div>
              </div>
            ) : (
              <>
                <div
                  className="clinic-anim"
                  style={{
                    fontSize: p(isCalling ? 54 : 32),
                    fontWeight: 500,
                    color: c.muted,
                    lineHeight: 1.25,
                  }}
                >
                  {CLINIC.patientLabel}
                </div>
                <En size={p(isCalling ? 30 : 20)} align="center">
                  {CLINIC.patientLabelEn}
                </En>
                <div style={{ height: p(10) }} />
                <PatientNumber
                  value={patientNo}
                  onChange={setInternalPatientNo}
                  p={p}
                  fit={isCalling ? fit : 1}
                  baseSize={isCalling ? NUMBER_SIZE : COMPACT_NUMBER_SIZE}
                  blinking={isBlinking}
                  brandNumberColor={brandNumberColor}
                />
                <div
                  style={{
                    marginTop: p(12),
                    padding: `${p(6)}px ${p(20)}px`,
                    borderRadius: 999,
                    background: "rgba(0,0,0,0.05)",
                    color: brandAccentColor,
                    fontSize: p(isCalling ? 28 : 22),
                    fontWeight: 700,
                  }}
                >
                  {!hasPatient ? "الغرفة متاحة جاهزة للدخول" : null}
                </div>

              </>
            )}
          </div>
        </div>
      </div>

      <div
        dir="rtl"
        className="clinic-anim"
        style={{
          position: "relative",
          background: "rgba(255,255,255,0.93)",
          borderTop: "2px solid #E3E9EA",
          padding: `${p(34)}px ${p(96)}px`,
          height: p(228),
          boxSizing: "border-box",
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) 2px minmax(0, 1fr)",
          alignItems: "center",
          columnGap: p(56),
          zIndex: 3,
        }}
      >
        <div
          key={`name-${doctor.id}`}
          className="doctor-switch-anim"
          style={{
            width: "100%",
            height: "100%",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            overflow: "hidden",
            textAlign: isCalling ? "right" : "center",
          }}
        >
          <div
            style={{
              fontSize: p(doctor.name.length > 26 ? 50 : 66),
              fontWeight: 600,
              lineHeight: 1.22,
              color: brandAccentColor,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {doctor.name}
          </div>
          <div style={{ height: p(4) }} />
          <div
            dir="ltr"
            style={{
              fontFamily: EN_FONT,
              fontSize: p(36),
              fontWeight: 500,
              color: c.muted,
              lineHeight: 1.3,
              letterSpacing: "0.01em",
              textAlign: isCalling ? "right" : "center",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {doctor.nameEn}
          </div>
        </div>

        <div style={{ height: "100%", width: 2, background: "#D5DDDE" }} />

        <div
          key={`spec-${doctor.id}`}
          className="doctor-switch-anim"
          style={{
            width: "100%",
            height: "100%",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: p(10),
            overflow: "hidden",
            textAlign: isCalling ? "right" : "center",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: p(longText ? 32 : 36),
                fontWeight: 500,
                color: c.muted,
                lineHeight: 1.35,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {doctor.specialty}
            </div>
            <div
              dir="ltr"
              style={{
                fontFamily: EN_FONT,
                fontSize: p(longText ? 25 : 28),
                fontWeight: 500,
                color: c.muted2,
                lineHeight: 1.3,
                letterSpacing: "0.01em",
                textAlign: isCalling ? "right" : "center",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {doctor.specialtyEn}
            </div>
          </div>
          {doctor.department && (
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: p(28),
                  fontWeight: 500,
                  color: c.muted,
                  lineHeight: 1.3,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {doctor.department}
              </div>
              {doctor.departmentEn && (
                <div
                  dir="ltr"
                  style={{
                    fontFamily: EN_FONT,
                    fontSize: p(22),
                    fontWeight: 500,
                    color: c.muted2,
                    lineHeight: 1.3,
                    letterSpacing: "0.01em",
                    textAlign: isCalling ? "right" : "center",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {doctor.departmentEn}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
