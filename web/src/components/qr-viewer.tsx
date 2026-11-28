"use client";

import * as React from "react";
import QRCode from "qrcode";
import { Download, Maximize2, Smartphone, Timer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppIcon } from "@/components/app-icon";
import { useRemaining } from "@/components/countdown";
import { cn } from "@/lib/utils";

/** 캔버스에 글을 폭에 맞춰 줄바꿈. 띄어쓰기 단위로 끊고, 한 낱말이 한 줄보다 길 때만 글자 단위로 끊어요 */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const out: string[] = [];
  const fits = (t: string) => ctx.measureText(t).width <= maxWidth;
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(?<=\s)/)) {
      if (fits(line + word)) {
        line += word;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = "";
      for (const ch of Array.from(word)) {
        if (!fits(line + ch) && line) {
          out.push(line);
          line = "";
        }
        line += ch;
      }
    }
    out.push(line.trimEnd());
  }
  if (out.length > maxLines) {
    const cut = out.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last && !fits(last + "…")) last = Array.from(last).slice(0, -1).join("");
    cut[maxLines - 1] = last + "…";
    return cut;
  }
  return out;
}

const FONT = "Pretendard, 'Noto Sans KR', sans-serif";

/** QR 코드를 큰 PNG(제목 · 안내 문구 · 주소 포함)로 만들어 저장 */
export async function saveQrImage(url: string, title: string, message?: string) {
  const W = 1200;
  const qrSize = 720;
  const pad = 90;
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = `800 56px ${FONT}`;
  const titleLines = wrapLines(measure, title, W - pad * 2, 3);
  measure.font = `500 40px ${FONT}`;
  const msgLines = message ? wrapLines(measure, message, W - pad * 2 - 60, 6) : [];
  const msgH = msgLines.length ? msgLines.length * 58 + 60 : 0;
  const titleH = 70 + titleLines.length * 72;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = titleH + 30 + msgH + 50 + qrSize + 260;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#111827";
  ctx.font = `800 56px ${FONT}`;
  titleLines.forEach((l, i) => ctx.fillText(l, W / 2, 116 + i * 72));

  let y = titleH + 30;
  if (msgLines.length) {
    ctx.fillStyle = "#f5f3ff";
    ctx.beginPath();
    ctx.roundRect(pad, y, W - pad * 2, msgH - 20, 28);
    ctx.fill();
    ctx.fillStyle = "#1f2937";
    ctx.font = `500 40px ${FONT}`;
    msgLines.forEach((l, i) => ctx.fillText(l, W / 2, y + 62 + i * 58));
    y += msgH;
  }
  y += 50;
  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, url, { width: qrSize, margin: 0, errorCorrectionLevel: "M" });
  ctx.drawImage(qr, (W - qrSize) / 2, y);
  y += qrSize;
  ctx.font = `500 40px ${FONT}`;
  ctx.fillStyle = "#4b5563";
  ctx.fillText(url.replace(/^https?:\/\//, ""), W / 2, y + 90);
  ctx.font = `700 34px ${FONT}`;
  ctx.fillStyle = "#7c5cf0";
  ctx.fillText("휴대폰 카메라로 찍으면 바로 열려요 · 쎈스드롭", W / 2, y + 180);

  const blob: Blob = await new Promise((r) => canvas.toBlob((b) => r(b!), "image/png"));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${title.replace(/[\\/:*?"<>|]/g, " ").trim() || "쎈스드롭"} QR.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** 닫히는 시각을 "오후 3:20" (오늘) 또는 "11월 30일 (일) 오후 3:20" 처럼 */
function formatCloseAt(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `오늘 ${time}`;
  const date = d.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  return `${date} ${time}`;
}

/** 숫자마다 같은 폭 칸에 넣어 초가 바뀌어도 글자가 흔들리지 않게 (tabular-nums 는 이 글꼴에서 0에 빗금이 생겨서) */
function Digits({ text }: { text: string }) {
  return (
    <>
      {Array.from(text).map((ch, i) => (
        <span key={i} className={cn("inline-block text-center", ch === ":" ? "w-[0.32em] -translate-y-[0.06em]" : "w-[0.6em]")}>
          {ch}
        </span>
      ))}
    </>
  );
}

/** 교실 화면용 큰 남은 시간. 5분 아래로 내려가면 주황, 닫히면 회색 */
function BigCountdown({ expiresAt }: { expiresAt: string }) {
  const left = useRemaining(expiresAt);
  if (left == null) return null;
  const done = left === 0;
  const urgent = !done && left < 5 * 60 * 1000;
  const s = Math.floor(left / 1000);
  const d = Math.floor(s / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const clock = h > 0 || d > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  return (
    <div
      role="timer"
      aria-live="off"
      className={cn(
        "relative w-full overflow-hidden rounded-[clamp(1.25rem,2.4vw,2.25rem)] px-[clamp(1.25rem,2.6vw,2.5rem)] py-[clamp(0.9rem,2.4vh,2rem)] text-white shadow-xl",
        done
          ? "bg-gray-400 shadow-gray-400/30"
          : urgent
            ? "bg-gradient-to-br from-amber-500 to-rose-500 shadow-rose-500/30"
            : "bg-gradient-to-br from-violet-600 via-violet-500 to-cyan-500 shadow-violet-500/30",
      )}
    >
      {/* 디지털 격자 무늬 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-20 [background-image:radial-gradient(rgba(255,255,255,.9)_1px,transparent_1px)] [background-size:14px_14px] [mask-image:linear-gradient(to_left,#000,transparent_70%)]"
      />
      <div className="relative flex items-center gap-2 text-[clamp(0.95rem,min(1.7vw,3vh),1.6rem)] font-semibold text-white/90">
        <Timer className={cn("size-[1.2em]", urgent && "animate-pulse")} />
        {done ? "링크가 닫혔어요" : urgent ? "곧 닫혀요! 남은 시간" : "링크가 닫히기까지"}
      </div>
      {!done && (
        <div className={cn("relative mt-[0.5vh] flex items-baseline gap-[0.25em] font-extrabold leading-none tracking-tight [font-feature-settings:normal]")}>
          {d > 0 && <span className="text-[clamp(2.25rem,min(6vw,11vh),6.5rem)]">{d}일</span>}
          <span className={d > 0 ? "text-[clamp(2.25rem,min(6vw,11vh),6.5rem)]" : "text-[clamp(3.5rem,min(10vw,19vh),11rem)]"}><Digits text={clock} /></span>
        </div>
      )}
      <div className="relative mt-[1vh] text-[clamp(0.9rem,min(1.5vw,2.6vh),1.4rem)] font-medium text-white/85">
        {done ? "새 링크를 만들어 다시 나눠 주세요" : `${formatCloseAt(expiresAt)}에 닫혀요`}
      </div>
    </div>
  );
}

/**
 * 교실 화면(프로젝터)에 띄우는 큰 QR (전체 화면).
 * 가로 화면: 왼쪽에 제목 · 안내 · 남은 시간, 오른쪽에 QR · 주소.
 * 세로 화면: 제목 → 남은 시간 → QR → 안내 순서로 위아래.
 * 화면 테마와 관계없이 늘 밝은 배경 (프로젝터에서 잘 보이게).
 */
export function QrViewer({
  url,
  title,
  message,
  expiresAt,
  open,
  onClose,
}: {
  url: string;
  title: string;
  message?: string;
  expiresAt?: string;
  open: boolean;
  onClose: () => void;
}) {
  const [svg, setSvg] = React.useState("");
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (open) QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then(setSvg).catch(() => {});
  }, [open, url]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.requestFullscreen?.().catch(() => {});
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [open, onClose]);

  if (!open) return null;
  const shortUrl = url.replace(/^https?:\/\//, "");
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label="QR 코드 크게 보기"
      className="fixed inset-0 z-[100] flex flex-col overflow-auto bg-[#f7f6fc] text-gray-900 [color-scheme:light]"
    >
      {/* 배경: 은은한 브랜드 빛 + 격자 */}
      <div aria-hidden className="pointer-events-none fixed inset-0">
        <div className="absolute -left-[10vw] -top-[20vh] size-[60vmax] rounded-full bg-violet-400/20 blur-[120px]" />
        <div className="absolute -bottom-[25vh] -right-[10vw] size-[55vmax] rounded-full bg-cyan-300/25 blur-[120px]" />
        <div className="absolute inset-0 opacity-60 [background-image:linear-gradient(to_right,rgba(17,24,39,.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(17,24,39,.05)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_80%_70%_at_50%_40%,#000_30%,transparent_100%)]" />
      </div>

      {/* 맨 위 막대: 앱 이름 · 버튼 */}
      <header className="relative flex items-center gap-3 px-[clamp(1rem,4vw,4rem)] pt-[clamp(0.75rem,3vh,2rem)]">
        <AppIcon className="size-[clamp(1.75rem,3.6vh,2.5rem)]" />
        <span className="text-[clamp(1rem,2.4vh,1.35rem)] font-extrabold tracking-tight">
          쎈스<span className="bg-gradient-to-r from-violet-600 to-cyan-500 bg-clip-text text-transparent">드롭</span>
        </span>
        <div className="ml-auto flex shrink-0 gap-2">
          <Button variant="outline" size="sm" className="border-gray-200 bg-white/80 text-gray-900 backdrop-blur hover:bg-white" onClick={() => saveQrImage(url, title, message)}>
            <Download /> <span className="max-sm:hidden">이미지로 저장</span>
          </Button>
          <Button variant="outline" size="sm" className="border-gray-200 bg-white/80 text-gray-900 backdrop-blur hover:bg-white" onClick={onClose} aria-label="닫기">
            <X /> <span className="max-sm:hidden">닫기</span>
          </Button>
        </div>
      </header>

      <main className="relative mx-auto grid w-full max-w-[1800px] flex-1 content-center items-center gap-[clamp(1rem,3vh,2.5rem)] px-[clamp(1rem,5vw,5rem)] py-[clamp(1rem,3vh,2.5rem)] landscape:grid-cols-[minmax(0,1fr)_auto] landscape:gap-x-[clamp(2rem,5vw,6rem)]">
        {/* 제목 + 안내 + 남은 시간 */}
        <section className="flex min-w-0 flex-col gap-[clamp(0.75rem,2.6vh,2rem)] portrait:contents">
          <h2 className="line-clamp-3 break-keep text-[clamp(1.75rem,min(4.2vw,7.5vh),4.75rem)] font-extrabold leading-[1.18] tracking-tight text-gray-950 portrait:order-1 portrait:text-center">
            {title}
          </h2>
          {message && (
            <div className="relative max-h-[26vh] overflow-auto rounded-[clamp(1rem,2vw,1.75rem)] border border-violet-200/70 bg-white/85 py-[clamp(0.75rem,2vh,1.5rem)] pl-[clamp(1.25rem,2.4vw,2.25rem)] pr-[clamp(1rem,2vw,1.75rem)] shadow-sm backdrop-blur portrait:order-4">
              <span aria-hidden className="absolute bottom-[18%] left-[clamp(0.5rem,1vw,0.9rem)] top-[18%] w-1.5 rounded-full bg-gradient-to-b from-violet-500 to-cyan-400" />
              <p className="whitespace-pre-wrap break-words text-[clamp(1.05rem,min(2.1vw,3.6vh),2.1rem)] font-medium leading-[1.55] text-gray-800">{message}</p>
            </div>
          )}
          {expiresAt && (
            <div className="portrait:order-2">
              <BigCountdown expiresAt={expiresAt} />
            </div>
          )}
        </section>

        {/* QR + 주소 */}
        <section className="flex flex-col items-center gap-[clamp(0.6rem,2vh,1.4rem)] portrait:order-3">
          <div className="rounded-[clamp(1.5rem,3vh,2.5rem)] bg-gradient-to-br from-violet-500 via-violet-400 to-cyan-400 p-[3px] shadow-2xl shadow-violet-500/25">
            <div className="rounded-[calc(clamp(1.5rem,3vh,2.5rem)-3px)] bg-white p-[clamp(0.9rem,3vh,2.25rem)]">
              <div
                className="aspect-square w-[min(72vw,40vh)] landscape:w-[min(38vw,58vh)] [&_svg]:h-full [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
          <p className="break-all text-center text-[clamp(1.15rem,min(2.4vw,4vh),2.4rem)] font-extrabold tracking-tight text-gray-900">{shortUrl}</p>
          <p className="flex items-center gap-1.5 text-[clamp(0.85rem,min(1.3vw,2.2vh),1.15rem)] font-medium text-gray-500">
            <Smartphone className="size-[1.15em]" /> 휴대폰 카메라로 찍거나 주소를 쳐서 열어요
          </p>
        </section>
      </main>
    </div>
  );
}

export function QrButtons({ onOpen, onSave }: { onOpen: () => void; onSave: () => void }) {
  return (
    <>
      <Button variant="outline" size="sm" onClick={onOpen}>
        <Maximize2 /> QR 크게 보기
      </Button>
      <Button variant="outline" size="sm" onClick={onSave}>
        <Download /> QR 저장
      </Button>
    </>
  );
}
