"use client";

import * as React from "react";
import Link from "next/link";
import { Ban, Crown, Eye, EyeOff, FileUp, Lock, LogIn, Plus, ShieldCheck, Sparkles, TriangleAlert, X } from "lucide-react";
import { Wizard, type WizardStep } from "@/components/wizard";
import { FileBadge } from "@/components/file-badge";
import { ShareManager } from "@/components/share-manager";
import { StatusPill } from "@/components/status-pill";
import { Wordmark } from "@/components/app-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioCard } from "@/components/ui/radio-card";
import { api, ApiError, localLinks } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import { encryptName, localNames, newPasswordKeys, newShareKey } from "@/lib/e2e";
import { periodLabel, sizeLabel, usePlan } from "@/lib/use-plan";
import type { Plan } from "@/lib/plans";
import { Dialog } from "@/components/ui/dialog";
import { ExpirePicker, fromLocalInput } from "@/components/expire-picker";
import { formatDate } from "@/lib/format";
import { hwpToPdf, preloadConverter } from "@/lib/convert";
import { useAuth } from "@/lib/auth";
import { baseOf, displayName, extOf, formatSize } from "@/lib/format";
import { FileNameInput } from "@/components/file-name-input";
import { cn } from "@/lib/utils";
import { ACCEPT, isAllowed, isHangul } from "@/lib/file-types";

/** 제목 최대 글자 수 (worker TITLE_MAX 와 같게). QR 화면 · 저장 이미지에서 두 줄 안에 들어가요 */
const TITLE_MAX = 40;

const OUTPUTS = [
  { value: "pdf", title: "PDF로 보내기", desc: "받는 사람은 PDF만" },
  { value: "both", title: "PDF + 원본", desc: "둘 다 받을 수 있게" },
  { value: "original", title: "원본 그대로", desc: "변환하지 않아요" },
] as const;

type Picked = { key: string; file: File; label: string; status: "waiting" | "uploading" | "converting" | "done" | "error"; error?: string; note?: string };
type Created = { id: string; adminToken: string; password: string; shareKey: Uint8Array<ArrayBuffer> };
/** 목록에는 보이지만 요금제 한도를 넘어 첨부되지 않는 파일: 크기 초과 · 개수 초과 */
type Block = "size" | "count";

/** 목록에 둘 수 있는 최대 줄 수 (첨부 불가 파일 포함) */
const LIST_MAX = 50;

/** 고른 순서대로 한도 안의 파일만 첨부. 크기를 넘으면 size, 개수를 넘으면 count */
function blocksOf(files: Picked[], maxBytes: number, maxFiles: number) {
  const out = new Map<string, Block>();
  let n = 0;
  for (const p of files) {
    if (p.file.size > maxBytes) out.set(p.key, "size");
    else if (n >= maxFiles) out.set(p.key, "count");
    else n++;
  }
  return out;
}

export function HostView({ onHome }: { onHome?: () => void } = {}) {
  const auth = useAuth();
  const { config, plan: limits, me, refresh: refreshPlan } = usePlan();
  const guest = limits.id === "guest";
  const maxBytes = limits.maxFileMb == null ? Infinity : limits.maxFileMb * 1024 * 1024;
  const left = me?.quotaBytes != null ? Math.max(0, me.quotaBytes - me.usedBytes) : null;

  const [files, setFiles] = React.useState<Picked[]>([]);
  const [output, setOutput] = React.useState<string>("pdf");
  const [title, setTitle] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPw, setShowPw] = React.useState(false);
  const [picked, setPicked] = React.useState<number | "custom" | null>(null);
  const [customAt, setCustomAt] = React.useState("");
  // 고른 값이 없거나 이 요금제에서 쓸 수 없는 값이면 기본값으로.
  const expire: number | "custom" =
    picked === "custom" ? (limits.maxCustomMinutes > 0 ? "custom" : limits.defaultExpire) : picked != null && limits.expireMinutes.includes(picked) ? picked : limits.defaultExpire;
  const [beyond, setBeyond] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [phase, setPhase] = React.useState<string | null>(null);
  const [over, setOver] = React.useState(false);
  /** 첨부 불가 안내 팝업에 보일 파일 */
  const [blockPop, setBlockPop] = React.useState<string[] | null>(null);
  const [created, setCreated] = React.useState<Created | null>(null);
  const [step, setStep] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const blocks = blocksOf(files, maxBytes, limits.maxFiles);
  /** 실제로 올릴 파일 (첨부 불가 제외) */
  const ready = files.filter((p) => !blocks.has(p.key));

  function addFiles(list: FileList | File[]) {
    setNotice(null);
    const next = [...files];
    for (const file of Array.from(list)) {
      const ext = extOf(file.name);
      if (!isAllowed(ext)) {
        setNotice(`이 형식은 올릴 수 없어요: ${file.name} (한글 · PDF · 오피스 문서 · 이미지 · 압축 · 음성 · 영상 가능)`);
        continue;
      }
      if (next.some((p) => p.file.name === file.name && p.file.size === file.size)) continue;
      if (next.length >= LIST_MAX) {
        setNotice(`목록에는 ${LIST_MAX}개까지 담을 수 있어요.`);
        break;
      }
      // 한도를 넘는 파일도 목록에는 남겨 두고, '첨부 불가'로 표시해 올리지 않아요.
      next.push({ key: `${file.name}-${file.size}-${Math.random()}`, file, label: baseOf(file.name), status: "waiting" });
    }
    setFiles(next);
    const before = new Set(files.map((p) => p.key));
    const fresh = [...blocksOf(next, maxBytes, limits.maxFiles).keys()].filter((k) => !before.has(k));
    if (fresh.length > 0) setBlockPop(fresh);
    // HWP · HWPX 가 있으면 변환 엔진을 미리 받아 둡니다.
    if (next.some((p) => isHangul(extOf(p.file.name)))) preloadConverter().catch(() => {});
  }

  function setStatus(key: string, status: Picked["status"], error?: string, note?: string) {
    setFiles((prev) => prev.map((p) => (p.key === key ? { ...p, status, error, note } : p)));
  }

  async function submit(e: React.FormEvent | null, acceptBeyondPlan = false) {
    e?.preventDefault();
    setNotice(null);
    setBeyond(null);
    if (files.length === 0) return setNotice("파일을 한 개 이상 올려 주세요.");
    if (ready.length === 0) return setNotice("첨부할 수 있는 파일이 없어요. 첨부 불가 파일을 빼거나 요금제를 올려 주세요.");
    if (password.length < 4) return setNotice("받는 사람 비밀번호를 4자 이상으로 정해 주세요.");
    const pickedSize = ready.reduce((n, p) => n + p.file.size, 0);
    if (left != null && pickedSize > left) {
      return setNotice(`${limits.name}은 열려 있는 링크의 파일을 합쳐 ${sizeLabel(limits.quotaMb)}까지 둘 수 있어요. 지금 ${formatSize(left)} 남았어요. 배포 기록에서 다 쓴 링크를 닫으면 자리가 생겨요.`);
    }
    const at = expire === "custom" ? fromLocalInput(customAt) : null;
    if (expire === "custom" && !at) return setNotice("링크가 닫힐 시각을 정해 주세요.");

    setBusy(true);
    try {
      // 종단간 암호화: 비밀번호에서 열쇠를 만들어요. 서버에는 비밀번호도, 진짜 파일 이름도 보내지 않아요.
      setPhase("비밀번호로 열쇠 만드는 중…");
      const pw = await newPasswordKeys(password);
      const names = ready.map((p) => displayName(p.label, p.file.name));
      const headers = { "Content-Type": "application/json", ...(await auth.authHeaders()) };
      const res = await api<{ id: string; adminToken: string; pepper: string; files: { id: string }[] }>("/api/shares", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title,
          message,
          authKey: pw.authKey,
          kdf: { iter: pw.meta.iter, salt: pw.meta.salt },
          output,
          ...(at ? { expiresAt: at.toISOString() } : { expireMinutes: expire }),
          acceptBeyondPlan,
          files: ready.map((p) => ({ name: `file.${extOf(p.file.name)}`, size: p.file.size })),
        }),
      });
      localLinks.add({ id: res.id, adminToken: res.adminToken, title: title || "배포 자료", createdAt: new Date().toISOString() });
      // 링크 열쇠를 만들어 비밀번호 열쇠로 감싸 맡기고, 파일 이름도 잠가서 보내요
      const { key: shareKey, wrap } = await newShareKey(pw.pwKey, res.pepper, res.id);
      await api(`/api/shares/${res.id}/key`, {
        method: "POST",
        headers: { "X-Admin-Token": res.adminToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          wrap,
          names: await Promise.all(res.files.map(async (f, i) => ({ id: f.id, enc: await encryptName(shareKey, f.id, names[i]) }))),
        }),
      });
      localNames.set(res.id, Object.fromEntries(res.files.map((f, i) => [f.id, names[i]])));
      setPhase(null);

      // 파일마다: 이 브라우저에서 PDF로 바꾼 뒤 올립니다. (원본은 필요할 때만 올려요)
      for (let i = 0; i < ready.length; i++) {
        const p = ready[i];
        const fileId = res.files[i].id;
        const ext = extOf(p.file.name);
        // 한글만 보내는 방식을 따르고, PDF는 PDF로, 다른 형식은 원본 그대로 보냅니다.
        const needsPdf = isHangul(ext) && output !== "original";
        const needsOriginal = isHangul(ext) ? output !== "pdf" : ext !== "pdf";
        const put = (kind: "pdf" | "original", body: Blob) =>
          uploadFile({
            shareId: res.id,
            fileId,
            kind,
            blob: body,
            name: p.file.name,
            headers: { "X-Admin-Token": res.adminToken },
            shareKey,
            onProgress: (r) => body.size > 8 * 1024 * 1024 && setStatus(p.key, "uploading", undefined, `${Math.floor(r * 100)}%`),
          }).then((status) => ({ status }));
        try {
          let status: Picked["status"] = "uploading";
          if (needsPdf) {
            setStatus(p.key, "converting", undefined, "변환 엔진 준비 중");
            let pdf: Blob;
            try {
              pdf = await hwpToPdf(p.file, (done, total) => setStatus(p.key, "converting", undefined, `${Math.min(done + 1, total)}/${total}쪽`));
            } catch (err) {
              const message = (err as Error).message || "PDF로 바꾸지 못했어요.";
              await api(`/api/shares/${res.id}/files/${fileId}/fail`, {
                method: "POST",
                headers: { "X-Admin-Token": res.adminToken, "Content-Type": "application/json" },
                body: JSON.stringify({ error: message }),
              }).catch(() => {});
              throw new Error(message);
            }
            setStatus(p.key, "uploading");
            status = (await put("pdf", pdf)).status;
          }
          if (ext === "pdf") {
            setStatus(p.key, "uploading");
            status = (await put("pdf", p.file)).status;
          }
          if (needsOriginal) {
            setStatus(p.key, "uploading");
            status = (await put("original", p.file)).status;
          }
          setStatus(p.key, status);
        } catch (err) {
          setStatus(p.key, "error", (err as Error).message);
        }
      }
      setCreated({ id: res.id, adminToken: res.adminToken, password, shareKey });
      refreshPlan();
    } catch (err) {
      const data = (err as ApiError).data;
      if (data?.code === "beyond_plan") setBeyond(String(data.proUntil ?? ""));
      else setNotice((err as Error).message);
    } finally {
      setBusy(false);
      setPhase(null);
    }
  }

  function reset() {
    setCreated(null);
    setStep(0);
    setFiles([]);
    setTitle("");
    setMessage("");
    setPassword("");
    setOutput("pdf");
    setPicked(null);
    setCustomAt("");
  }

  const headersFor = React.useCallback(async (): Promise<Record<string, string>> => {
    return created ? { "X-Admin-Token": created.adminToken } : {};
  }, [created]);

  if (created) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
        <ShareManager id={created.id} headers={headersFor} password={created.password} shareKey={created.shareKey} onDeleted={reset} onMissing={reset} />
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={reset}>
            <Plus /> 새 링크 만들기
          </Button>
        </div>
      </div>
    );
  }

  const hasHangul = files.some((p) => isHangul(extOf(p.file.name)));
  const steps: WizardStep[] = [
    {
      title: "파일 올리기",
      hint: "나눠 줄 파일을 골라 주세요. 한글(HWP · HWPX)은 보이는 그대로 PDF로 바꿔 줘요.",
      check: () =>
        files.length === 0
          ? "파일을 한 개 이상 올려 주세요."
          : ready.length === 0
            ? "첨부할 수 있는 파일이 없어요. 첨부 불가 파일을 빼거나 요금제를 올려 주세요."
            : null,
      content: (
        <>
            <div
              role="button"
              tabIndex={0}
              onClick={() => !busy && inputRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                if (!busy) addFiles(e.dataTransfer.files);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-9 text-center transition-colors",
                over ? "border-brand bg-brand/5" : "border-input hover:border-brand/60 hover:bg-brand/5",
              )}
            >
              <span className="grid size-12 place-items-center rounded-full bg-gradient-to-br from-brand to-brand-2 text-white shadow-lg shadow-brand/25">
                <FileUp className="size-5" />
              </span>
              <span className="font-semibold">눌러서 고르거나 끌어다 놓으세요</span>
              <span className="text-xs text-muted-foreground">
                한글 · PDF · 오피스 · 이미지 · 영상 등 · 최대 {limits.maxFiles}개 · 파일당 {limits.maxFileMb == null ? "크기 제한 없음" : sizeLabel(limits.maxFileMb)}
                {left != null && ` · 남은 공간 ${formatSize(left)}`}
              </span>
            </div>
            <input
              ref={inputRef}
              type="file"
              hidden
              multiple
              accept={ACCEPT}
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />

            {files.length > 0 && (
              <ul className="mt-3 space-y-2">
                {files.map((p) => {
                  const block = blocks.get(p.key);
                  return (
                  <li
                    key={p.key}
                    className={cn("flex items-center gap-3 rounded-lg border px-3 py-2.5", block && "border-dashed border-destructive/40 bg-destructive/[0.03]")}
                  >
                    <span className={cn(block && "opacity-50 grayscale")}>
                      <FileBadge ext={extOf(p.file.name)} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block", block && "opacity-60")}>
                        <FileNameInput
                          value={p.label}
                          ext={extOf(p.file.name)}
                          disabled={busy || p.status !== "waiting" || !!block}
                          onChange={(v) => setFiles((prev) => prev.map((x) => (x.key === p.key ? { ...x, label: v } : x)))}
                        />
                      </span>
                      <span className={cn("block truncate text-xs", p.error || block ? "text-destructive" : "text-muted-foreground")}>
                        {(block &&
                          `${formatSize(p.file.size)} · ${
                            block === "size" ? `파일당 ${sizeLabel(limits.maxFileMb)} 초과` : `${limits.maxFiles}개 초과`
                          }`) ||
                          p.error ||
                          (p.note && p.status === "converting"
                            ? `PDF로 바꾸는 중 · ${p.note}`
                            : p.note && p.status === "uploading"
                              ? `${formatSize(p.file.size)} · 올리는 중 ${p.note}`
                              : formatSize(p.file.size))}
                      </span>
                    </span>
                    {block && (
                      <button
                        type="button"
                        onClick={() => setBlockPop([p.key])}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive/15"
                      >
                        <Ban className="size-3" />
                        첨부 불가
                      </button>
                    )}
                    {block && busy ? null : busy || p.status !== "waiting" ? (
                      <StatusPill status={p.status} />
                    ) : (
                      <button
                        type="button"
                        aria-label="빼기"
                        className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                        onClick={() => setFiles(files.filter((x) => x.key !== p.key))}
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </li>
                  );
                })}
              </ul>
            )}

            {blocks.size > 0 && !busy && (
              <p className="mt-2 text-xs text-destructive">
                첨부 불가 {blocks.size}개는 링크에 올라가지 않아요. {ready.length}개만 보내요.
              </p>
            )}
            {files.length > 0 && !busy && (
              <p className="mt-2 text-xs text-muted-foreground">파일 이름을 누르면 받는 사람에게 보일 이름을 바꿀 수 있어요.</p>
            )}

            {guest && auth.ready && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-brand/5 px-3 py-2.5 text-sm">
                <Sparkles className="size-4 shrink-0 text-brand" />
                <span className="flex-1 text-muted-foreground">
                  로그인하면 무료 멤버십으로 <b className="text-foreground">{config.plans.member.maxFiles}개 · 파일당 {sizeLabel(config.plans.member.maxFileMb)} · {periodLabel(config.plans.member.maxCustomMinutes)}</b>까지 올릴 수 있어요.
                </span>
                <Link href="/login/" className="shrink-0 font-semibold text-brand">
                  로그인
                </Link>
              </div>
            )}
            {limits.id === "member" && files.some((p) => p.file.size > maxBytes * 0.5) && (
              <div className="mt-3 flex items-center gap-2 rounded-lg bg-brand/5 px-3 py-2.5 text-sm">
                <Sparkles className="size-4 shrink-0 text-brand" />
                <span className="flex-1 text-muted-foreground">
                  큰 파일을 자주 보내면 <b className="text-foreground">프로</b>가 편해요. 파일 크기 제한 없이 {sizeLabel(config.plans.pro.quotaMb)}까지, 1년 보관.
                </span>
                <Link href="/plans/" className="shrink-0 font-semibold text-brand">
                  요금제
                </Link>
              </div>
            )}
        </>
      ),
    },
    ...(hasHangul
      ? [
          {
            title: "보내는 방식",
            hint: "한글 파일을 어떻게 보낼까요?",
            content: (
              <>
            <div className="grid gap-2 sm:grid-cols-3">
              {OUTPUTS.map((o) => (
                <RadioCard key={o.value} name="output" value={o.value} checked={output === o.value} onSelect={setOutput}>
                  <span>
                    <span className="block font-semibold">{o.title}</span>
                    <span className="block text-xs text-muted-foreground">{o.desc}</span>
                  </span>
                </RadioCard>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">PDF · 이미지 · 오피스 문서 등 다른 파일은 고른 방식과 상관없이 그대로 보내요.</p>
              </>
            ),
          },
        ]
      : []),
    {
      title: "자동 삭제",
      hint: "정한 시간이 지나면 링크가 닫히고 파일이 지워져요.",
      content: (
        <>
            <ExpirePicker
              options={config.expireOptions}
              plan={limits}
              value={expire}
              customAt={customAt}
              onChange={setPicked}
              onCustomAt={setCustomAt}
              minCustomMinutes={config.minCustomMinutes}
              disabled={busy}
            />
        </>
      ),
    },
    {
      title: "링크 설정",
      hint: "받는 사람에게 보일 제목과 비밀번호를 정해 주세요.",
      check: () => (password.length < 4 ? "받는 사람 비밀번호를 4자 이상으로 정해 주세요." : null),
      content: (
        <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="title">제목</Label>
                <span className={cn("text-xs tabular-nums", title.length >= TITLE_MAX ? "font-semibold text-brand" : "text-muted-foreground")}>
                  {title.length}/{TITLE_MAX}
                </span>
              </div>
              <Input id="title" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))} placeholder="예) 2학기 기말고사 3학년 수학" />
              <p className="text-xs text-muted-foreground">QR 화면에 크게 보여서 {TITLE_MAX}자까지 쓸 수 있어요. 자세한 설명은 안내 메시지에 적어 주세요.</p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="message">
                  안내 메시지 <span className="font-normal text-muted-foreground">(선택)</span>
                </Label>
                <span className="text-xs text-muted-foreground">{message.length}/1000</span>
              </div>
              <Textarea
                id="message"
                value={message}
                maxLength={1000}
                rows={3}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={"예) 3학년 여러분, 기말고사 수고 많았어요! 과목별 정답과 해설이에요.\n궁금한 점은 담임 선생님께 물어보세요."}
              />
              <p className="text-xs text-muted-foreground">어떤 자료인지, 인사말 등을 적으면 링크를 연 사람에게 바로 보여요. 비밀번호 같은 비밀 정보는 적지 마세요.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw">받는 사람 비밀번호</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="pw"
                  type={showPw ? "text" : "password"}
                  value={password}
                  maxLength={64}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="4자 이상"
                  className="pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 보기"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">링크를 받은 사람이 이 비밀번호를 넣어야 파일 목록이 보여요.</p>
            </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="mt-px size-3.5 shrink-0 text-brand" />
            <span>
              파일과 파일 이름은 이 브라우저에서 비밀번호로 잠근 뒤 올라가요. 서버에는 잠긴 파일만 있어서 쎈스드롭 운영자도 열어 볼 수 없어요.
              비밀번호를 잊으면 아무도 풀 수 없으니, 짐작하기 어려운 비밀번호를 쓰세요.
            </span>
          </p>
          {busy && (
            <ul className="space-y-1.5 rounded-xl border bg-muted/30 p-3">
              {ready.map((p) => (
                <li key={p.key} className="flex items-center gap-2 text-sm">
                  <FileBadge ext={extOf(p.file.name)} />
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                  {p.note && <span className="text-xs tabular-nums text-muted-foreground">{p.note}</span>}
                  <StatusPill status={p.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
  ];
  const at = Math.min(step, steps.length - 1);

  return (
    <div className="relative">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
        <div className="mb-6 animate-fade-up">
          <p className="text-sm font-semibold text-brand">파일 배포하기</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
            파일 올리고, <span className="text-gradient">링크 하나로</span>
          </h1>
        </div>

        {me?.lapse && <LapseBanner lapse={me.lapse} />}

        <Wizard
          steps={steps}
          step={at}
          onStep={setStep}
          busy={busy}
          notice={notice}
          onBack={onHome}
          onFinish={() => submit(null)}
          finishLabel={busy ? (phase ?? "잠그고 올리는 중… 창을 닫지 마세요") : "공유 링크 만들기"}
        />

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Wordmark /> · {limits.name} · 올린 파일은 정한 시간이 지나면 지워져요 ·{" "}
          <Link href="/plans/" className="underline-offset-2 hover:underline">
            요금제
          </Link>
        </p>

        <BlockedDialog
          files={(blockPop ?? []).map((k) => files.find((p) => p.key === k)).filter((p): p is Picked => !!p && blocks.has(p.key))}
          blocks={blocks}
          total={files.length}
          plan={limits}
          member={config.plans.member}
          pro={config.plans.pro}
          onClose={() => setBlockPop(null)}
          onRemove={() => {
            const drop = new Set(blockPop ?? []);
            setFiles((prev) => prev.filter((p) => !drop.has(p.key)));
            setBlockPop(null);
          }}
        />

        <Dialog
          open={beyond != null}
          onClose={() => setBeyond(null)}
          title="구독 기간 이후까지 배포돼요!"
          description={
            <>
              프로 구독이 {beyond ? formatDate(beyond) : ""}에 끝나요. 고른 마감은 그보다 늦어요. 구독이 끝나고 {7}일 안에 갱신하지 않으면 멤버십 한도를 넘는 이 링크와 파일은 <b>영구 삭제</b>돼요.
            </>
          }
        >
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setBeyond(null)}>
              마감 다시 정하기
            </Button>
            <Button variant="brand" onClick={() => submit(null, true)}>
              확인하고 만들기
            </Button>
          </div>
        </Dialog>
      </div>
    </div>
  );
}

/** 프로가 곧 끝나거나 끝난 뒤 유예 중: 갱신하지 않으면 닫힐 링크 */
export function LapseBanner({ lapse }: { lapse: { proUntil: string; closesAt: string; links: number } }) {
  const ended = Date.parse(lapse.proUntil) < Date.now();
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
      <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
      <p className="flex-1">
        <b>
          프로가 {formatDate(lapse.proUntil)}에 {ended ? "끝났어요" : "끝나요"}. 갱신하지 않으면 {formatDate(lapse.closesAt)}에 링크 {lapse.links}개가 닫혀요.
        </b>{" "}
        멤버십 한도(파일당 20MB · 7일 · 1GB)를 넘는 링크는 닫히고 파일은 영구 삭제돼요.{" "}
        <Link href="/plans/" className="font-semibold text-brand">
          요금제 보기
        </Link>
      </p>
    </div>
  );
}

/** 요금제 한도를 넘는 파일: 목록에는 있지만 첨부 불가. 업그레이드 안내 */
function BlockedDialog({
  files,
  blocks,
  total,
  plan,
  member,
  pro,
  onClose,
  onRemove,
}: {
  files: Picked[];
  blocks: Map<string, Block>;
  /** 목록 전체 파일 수 */
  total: number;
  plan: Plan;
  member: Plan;
  pro: Plan;
  onClose: () => void;
  onRemove: () => void;
}) {
  const sizeOver = files.filter((p) => blocks.get(p.key) === "size");
  const countOver = files.filter((p) => blocks.get(p.key) === "count");
  const mb = (p: Picked) => p.file.size / 1024 / 1024;
  // 나그네: 멤버십(무료)으로 충분한지, 프로가 필요한지
  const memberEnough =
    plan.id === "guest" && sizeOver.every((p) => member.maxFileMb == null || mb(p) <= member.maxFileMb) && total <= member.maxFiles;
  const upgrade: "member" | "pro" | null = plan.id === "pro" ? null : memberEnough ? "member" : "pro";

  const reason = [
    sizeOver.length > 0 && `${plan.name}은 파일 하나에 ${sizeLabel(plan.maxFileMb)}까지`,
    countOver.length > 0 && `한 번에 ${plan.maxFiles}개까지`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Dialog
      open={files.length > 0}
      onClose={onClose}
      title={files.length > 1 ? `첨부할 수 없는 파일이 ${files.length}개 있어요` : "이 파일은 첨부할 수 없어요"}
      description={
        <>
          {reason} 올릴 수 있어요. 목록에는 그대로 보여 드리지만, <b className="text-foreground">이 파일은 링크에 첨부되지 않아요.</b>
        </>
      }
    >
      <ul className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border bg-muted/30 p-3">
        {files.map((p) => (
          <li key={p.key} className="flex items-center gap-2 text-sm">
            <FileBadge ext={extOf(p.file.name)} />
            <span className="min-w-0 flex-1 truncate">{p.file.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-destructive">
              {blocks.get(p.key) === "size" ? formatSize(p.file.size) : "개수 초과"}
            </span>
          </li>
        ))}
      </ul>

      {upgrade === "member" && (
        <div className="mt-4 rounded-xl bg-brand/5 p-4 text-sm">
          <p className="flex items-center gap-1.5 font-semibold">
            <Sparkles className="size-4 text-brand" /> 로그인만 하면 무료로 올릴 수 있어요
          </p>
          <p className="mt-1 text-muted-foreground">
            멤버십은 <b className="text-foreground">파일당 {sizeLabel(member.maxFileMb)} · 한 번에 {member.maxFiles}개 · {periodLabel(member.maxCustomMinutes)}</b>까지예요. WSNS 계정으로 바로 시작해요.
          </p>
        </div>
      )}
      {upgrade === "pro" && (
        <div className="mt-4 rounded-xl border border-brand/30 bg-gradient-to-br from-brand/10 to-brand-2/10 p-4 text-sm">
          <p className="flex items-center gap-1.5 font-semibold">
            <Crown className="size-4 text-brand" /> 올리고 싶다면 프로로 업그레이드해 주세요
          </p>
          <p className="mt-1 text-muted-foreground">
            프로는 <b className="text-foreground">연 {pro.pricePerYear.toLocaleString()}원</b>으로 파일 크기 제한 없이 한 번에 {pro.maxFiles}개, 열린 링크 합계 {sizeLabel(pro.quotaMb)}까지 {periodLabel(pro.maxCustomMinutes)} 동안 보관해요.
          </p>
        </div>
      )}
      {upgrade === null && (
        <p className="mt-4 text-sm text-muted-foreground">나머지 파일은 링크를 하나 더 만들어 보내 주세요.</p>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onRemove}>
          목록에서 빼기
        </Button>
        {upgrade === "member" && (
          <Link href="/login/" className={buttonVariants({ variant: "brand" })}>
            <LogIn /> 로그인하고 올리기
          </Link>
        )}
        {upgrade === "pro" && (
          <Link href="/plans/" className={buttonVariants({ variant: "brand" })}>
            <Crown /> 프로 시작하기
          </Link>
        )}
        {upgrade === null && (
          <Button variant="brand" onClick={onClose}>
            확인
          </Button>
        )}
      </div>
    </Dialog>
  );
}
