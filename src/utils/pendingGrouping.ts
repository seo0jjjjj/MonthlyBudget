/**
 * ============================================================================
 * [유틸리티] 카카오뱅크 · 삼성페이 교차 앱 중복 결제 묶음 및 분리 엔진 (pendingGrouping.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    카카오뱅크 계좌/체크카드를 삼성페이에 연결해 결제하면 휴대폰 알림창에
 *    ① 카카오뱅크 출금 알림과 ② 삼성페이 결제 완료 알림이 동시에 2건 발생합니다.
 *    사용자가 실수로 같은 지출을 2번 등록하지 않도록, 금액·유형·시각이 일치하는 교차 앱 알림은
 *    임의로 삭제하지 않고 1건의 묶음 항목으로 합쳐 보여주며, 원할 때는 언제든
 *    `2건으로 분리`하여 각각 등록할 수 있도록 설계했습니다.
 *
 * 2. 중복 판단 및 이름 우선순위 원리:
 *    - 출처 앱이 서로 다르고(`KAKAOBANK_PUSH` vs `SAMSUNG_PAY`),
 *      거래 유형과 금액(`> 0`)이 같으며, 시각 차이가 5분 이내일 때 동일 결제로 판정합니다.
 *    - 사용자가 직접 분리한 항목(`manuallyUnbundled: true`)은 다시 합쳐지지 않게 보호합니다.
 * ============================================================================
 */
import type {
  PendingDetectedItem,
  PendingDetectedSourceItem,
} from '../components/KakaoDetectModal';
import { PushAppSource } from './kakaoBankParser';

const GENERIC_MERCHANTS = new Set([
  '카카오뱅크 출금',
  '카카오뱅크 입금',
  '삼성페이 결제',
  '거래처 확인 필요',
  '카카오페이',
]);

/** `"HH:MM"` 형식의 시각 문자열을 0시 기준 분(0~1439) 단위로 변환합니다. */
function parseTimeMinutes(timeStr: string): number | null {
  const m = timeStr.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

/** 두 대기 항목이 5분 이내의 근접 시각에 발생했는지 판정합니다. */
function isCloseInTime(a: PendingDetectedItem, b: PendingDetectedItem): boolean {
  if (a.timestampMillis && b.timestampMillis) {
    return Math.abs(a.timestampMillis - b.timestampMillis) <= 5 * 60_000;
  }
  const minA = parseTimeMinutes(a.time);
  const minB = parseTimeMinutes(b.time);
  if (minA !== null && minB !== null) {
    const diff = Math.abs(minA - minB);
    return diff <= 5 || Math.abs(diff - 1440) <= 5;
  }
  return a.time === b.time;
}

/** 묶음 대표 가맹점명을 고를 때 일반 용어보다 구체적 상호명을 우선 선택합니다. */
function pickPreferredMerchant(a: string, b: string): string {
  const aGeneric = GENERIC_MERCHANTS.has(a.trim());
  const bGeneric = GENERIC_MERCHANTS.has(b.trim());
  if (aGeneric && !bGeneric) return b;
  if (!aGeneric && bGeneric) return a;
  return b.length > a.length ? b : a;
}

function toSourceSnapshot(
  item: PendingDetectedItem,
  rawLabel?: string
): PendingDetectedSourceItem {
  const src: PushAppSource = item.source ?? 'KAKAOBANK_PUSH';
  return {
    id: item.id,
    source: src,
    merchant: item.merchant,
    amount: item.amount,
    type: item.type ?? 'EXPENSE',
    category: item.category,
    time: item.time,
    timestampMillis: item.timestampMillis,
    dedupKey: item.dedupKey,
    rawLabel,
  };
}

/**
 * 카카오뱅크와 삼성페이에서 각각 감지된 동일 결제를 1건으로 묶습니다.
 * 단, 원본 2건의 정보는 삭제하지 않고 `groupedSources`에 그대로 보관합니다.
 */
export function groupCrossAppPendingItems(
  items: (PendingDetectedItem & { manuallyUnbundled?: boolean; rawLabel?: string })[]
): PendingDetectedItem[] {
  const consumed = new Set<string>();
  const result: PendingDetectedItem[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const cur = items[i];
    if (consumed.has(cur.id)) continue;

    // 이미 묶여 있거나 사용자가 수동으로 분리한 항목은 그대로 유지합니다.
    if (
      (cur.groupedSources && cur.groupedSources.length > 1) ||
      cur.manuallyUnbundled ||
      cur.amount <= 0
    ) {
      consumed.add(cur.id);
      result.push(cur);
      continue;
    }

    const curSource: PushAppSource = cur.source ?? 'KAKAOBANK_PUSH';
    let matchIndex = -1;

    for (let j = i + 1; j < items.length; j += 1) {
      const candidate = items[j];
      if (consumed.has(candidate.id)) continue;
      if (
        (candidate.groupedSources && candidate.groupedSources.length > 1) ||
        candidate.manuallyUnbundled ||
        candidate.amount <= 0
      ) {
        continue;
      }

      const candSource: PushAppSource = candidate.source ?? 'KAKAOBANK_PUSH';
      if (candSource === curSource) continue;
      if ((cur.type ?? 'EXPENSE') !== (candidate.type ?? 'EXPENSE')) continue;
      if (cur.amount !== candidate.amount) continue;
      if (!isCloseInTime(cur, candidate)) continue;

      matchIndex = j;
      break;
    }

    if (matchIndex >= 0) {
      const partner = items[matchIndex];
      consumed.add(cur.id);
      consumed.add(partner.id);

      const firstSnap = toSourceSnapshot(cur, cur.rawLabel);
      const secondSnap = toSourceSnapshot(partner, partner.rawLabel);
      const preferredMerchant = pickPreferredMerchant(cur.merchant, partner.merchant);
      const preferredCategory =
        cur.category !== '기타' ? cur.category : partner.category;

      result.push({
        id: `bundle_${cur.id}_${partner.id}`,
        merchant: preferredMerchant,
        originalMerchant: preferredMerchant,
        amount: cur.amount,
        type: cur.type ?? 'EXPENSE',
        category: preferredCategory,
        time: cur.time,
        timestampMillis: cur.timestampMillis ?? partner.timestampMillis,
        source: curSource,
        dedupKey: cur.dedupKey,
        mergedDedupKeys: [
          cur.dedupKey,
          partner.dedupKey,
          ...(cur.mergedDedupKeys ?? []),
          ...(partner.mergedDedupKeys ?? []),
        ],
        groupedSources: [firstSnap, secondSnap],
        needsConfirmation: Boolean(cur.needsConfirmation || partner.needsConfirmation),
      });
    } else {
      consumed.add(cur.id);
      result.push({
        ...cur,
        originalMerchant: cur.originalMerchant ?? cur.merchant,
      });
    }
  }

  return result;
}

/**
 * 묶여 있는 교차 앱 결제 항목 1건을 사용자가 원할 때 원래의 개별 항목(2건)으로 분리합니다.
 */
export function unbundlePendingItem(
  item: PendingDetectedItem
): (PendingDetectedItem & { manuallyUnbundled?: boolean })[] {
  if (!item.groupedSources || item.groupedSources.length <= 1) {
    return [item];
  }
  return item.groupedSources.map((src) => ({
    id: src.id,
    merchant: src.merchant,
    originalMerchant: src.merchant,
    amount: src.amount,
    type: src.type ?? item.type ?? 'EXPENSE',
    category: src.category ?? item.category,
    time: src.time,
    timestampMillis: src.timestampMillis ?? item.timestampMillis,
    source: src.source,
    dedupKey: src.dedupKey,
    manuallyUnbundled: true,
    needsConfirmation: src.amount <= 0,
  }));
}
