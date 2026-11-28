"use client";

import * as React from "react";
import { ArrowRight, Clock, FileText, FolderArchive, Inbox, Lock, MessageSquareText, QrCode, Send, Users } from "lucide-react";
import { CollectHostView } from "@/components/collect-host-view";
import { HostView } from "@/components/host-view";
import { HOME_EVENT } from "@/lib/home";
import { cn } from "@/lib/utils";

export type Mode = "share" | "collect";


const readMode = (): Mode | null => {
  const h = window.location.hash.replace("#", "");
  return h === "share" || h === "collect" ? h : null;
};

/**
 * 첫 화면: 기능 소개 + '파일 배포하기' · '수합하기' 중 고르기 → 같은 화면에서 한 단계씩 진행.
 * 고른 것은 주소 끝(#share · #collect)에 적어 두어 뒤로 가기로 첫 화면에 돌아올 수 있어요.
 */
export function HomeView({ initial = null }: { initial?: Mode | null }) {
  const [mode, setMode] = React.useState<Mode | null>(initial);

  React.useEffect(() => {
    const sync = () => setMode(readMode() ?? null);
    if (initial) {
      if (!readMode()) history.replaceState(null, "", `#${initial}`);
    } else sync();
    const home = () => {
      if (readMode()) history.pushState(null, "", window.location.pathname + window.location.search);
      setMode(null);
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    window.addEventListener(HOME_EVENT, home);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
      window.removeEventListener(HOME_EVENT, home);
    };
  }, [initial]);

  const choose = React.useCallback((m: Mode | null) => {
    if (m) window.location.hash = m;
    else history.pushState(null, "", window.location.pathname + window.location.search);
    setMode(m);
    window.scrollTo({ top: 0 });
  }, []);
  const goHome = React.useCallback(() => choose(null), [choose]);

  if (mode === "share") return <HostView onHome={goHome} />;
  if (mode === "collect") return <CollectHostView onHome={goHome} />;

  return (
    <div className="relative">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-16">
        <div className="animate-fade-up text-center">
          <p className="text-sm font-semibold text-brand">쎈스드롭 · WSNS 쎈스 시리즈</p>
          <h1 className="mt-2 text-[clamp(2rem,7vw,3.25rem)] font-extrabold leading-[1.15] tracking-tight">
            나눠 주고, 걷는 일을
            <br />
            <span className="text-gradient">링크 하나로</span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
            강의자료 · 시험지는 비밀번호 링크와 QR로 나눠 주고, 과제는 구글 설문지 · 드라이브 없이 이름과 함께 한 번에 걷어요. 강의가 끝나면 링크도 파일도 흔적 없이 사라져요.
          </p>
        </div>

        <div className="mt-9 grid gap-3 sm:grid-cols-2">
          <Choice
            onClick={() => choose("share")}
            icon={<Send />}
            title="파일 배포하기"
            desc="강의자료를 올려 비밀번호 링크 · QR로 나눠 줘요."
            points={["한글은 보이는 그대로 PDF로", "교실 화면에 QR 하나면 모두가 휴대폰으로", "강의가 끝나는 시각에 링크도 파일도 삭제"]}
          />
          <Choice
            onClick={() => choose("collect")}
            icon={<Inbox />}
            title="수합하기"
            desc="설문지 · 드라이브 대신 링크 하나로 과제를 걷어요."
            points={["학생은 로그인 없이 이름 적고 파일 올리면 끝", "명단을 넣으면 안 낸 학생이 바로, ZIP으로 한 번에", "비밀번호로 우리 반만, 학생끼리는 서로 못 봐요"]}
            accent
          />
        </div>

        <h2 className="mt-14 text-center text-lg font-bold">이래서 쎈스드롭이에요</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          <Feature icon={<Clock />} title="강의 끝나면 사라지는 링크" desc="마감 시각을 강의 끝나는 시간에 맞추면 그 순간 링크가 닫히고 파일까지 지워져요. 웹에 아무것도 남지 않아요." />
          <Feature icon={<Inbox />} title="설문지 · 드라이브 없이 한 번에" desc="설문지 만들고 폴더 권한 맞출 필요 없이, 학생은 링크 열고 이름 적고 파일 올리면 끝." />
          <Feature icon={<Users />} title="이름과 함께 모여요" desc="누가 냈는지 이름별로 모이고, 명단과 비교해 안 낸 학생을 바로 알려 줘요." />
          <Feature icon={<Lock />} title="모르는 사람은 못 들어와요" desc="나눠 주는 링크도 걷는 링크도 비밀번호를 아는 사람만. 낸 과제는 선생님만 받아요." />
          <Feature icon={<FileText />} title="한글은 그대로 PDF" desc="HWP · HWPX를 내 브라우저에서 보이는 그대로 PDF로. 한글 없는 휴대폰에서도 열려요." />
          <Feature icon={<QrCode />} title="QR 한 장으로 교실 전체" desc="QR을 교실 화면에 크게 띄우면 모두가 각자 휴대폰으로 받아요. 이미지로 저장도 돼요." />
          <Feature icon={<FolderArchive />} title="ZIP 한 번에" desc="모은 과제를 학생별 폴더나 '이름_파일명'으로 묶어 한 번에 내려받아요." />
          <Feature icon={<MessageSquareText />} title="안내 문구 · 남은 시간" desc="‘수고 많았어요!’ 같은 한마디와 링크가 닫히기까지 남은 시간을 받는 화면에 보여 줘요." />
          <Feature icon={<Send />} title="짧은 주소, 설치 없이" desc="drop.wsns.studio/k3m9qr 처럼 직접 칠 수 있는 주소. 받는 사람은 앱도 가입도 필요 없어요." />
        </ul>
      </div>
    </div>
  );
}

function Choice({ onClick, icon, title, desc, points, accent }: { onClick: () => void; icon: React.ReactNode; title: string; desc: string; points: string[]; accent?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex flex-col rounded-2xl border bg-card p-6 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand/60 hover:shadow-lg hover:shadow-brand/10 active:scale-[0.99]",
        accent && "border-brand/30",
      )}
    >
      <span className="grid size-12 place-items-center rounded-xl bg-gradient-to-br from-brand to-brand-2 text-white shadow-lg shadow-brand/25 [&_svg]:size-6">{icon}</span>
      <span className="mt-4 text-xl font-extrabold tracking-tight">{title}</span>
      <span className="mt-1 text-sm text-muted-foreground">{desc}</span>
      <ul className="mt-4 space-y-1.5 text-sm">
        {points.map((p) => (
          <li key={p} className="flex items-start gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand" />
            {p}
          </li>
        ))}
      </ul>
      <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand">
        시작하기 <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

function Feature({ icon, title, desc }: { icon: React.ReactNode; title: string; desc: string }) {
  return (
    <li className="rounded-xl border bg-card p-4">
      <span className="grid size-9 place-items-center rounded-lg bg-brand/10 text-brand [&_svg]:size-4.5">{icon}</span>
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
    </li>
  );
}
