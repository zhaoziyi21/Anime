"use client";

import { useState } from "react";
import { AssetsClient } from "@/components/assets/AssetsClient";
import { CardsClient } from "@/components/cards/CardsClient";
import { SetCardsClient } from "@/components/cards/SetCardsClient";

type TabKey = "MATERIAL" | "ROLE" | "SCENE" | "ITEM" | "STYLE" | "VOICE" | "SET";

const TABS: { key: TabKey; label: string }[] = [
  { key: "MATERIAL", label: "散素材" },
  { key: "ROLE", label: "角色卡" },
  { key: "SCENE", label: "场景卡" },
  { key: "ITEM", label: "物品卡" },
  { key: "STYLE", label: "风格卡" },
  { key: "VOICE", label: "音色" },
  { key: "SET", label: "设定卡" },
];

export function AssetsPageClient() {
  const [tab, setTab] = useState<TabKey>("MATERIAL");

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap gap-1 border-b border-ink-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm transition ${
              tab === t.key
                ? "border-brand font-medium text-brand-600"
                : "border-transparent text-ink-500 hover:text-ink-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "MATERIAL" ? (
        <AssetsClient />
      ) : tab === "SET" ? (
        <SetCardsClient />
      ) : (
        <CardsClient type={tab} />
      )}
    </div>
  );
}
