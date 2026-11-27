/**
 * ============================================================================
 * [유틸리티] "다음에도 기억" 거래처명 자동 치환 규칙 관리 (merchantMappings.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    사용자가 결제 등록 또는 수정 시 거래처명을 바꾸면서 "다음에도 기억"을 체크한 경우에만
 *    `원래 이름 -> 변경된 이름` 매핑을 저장하고, 이후 동일한 원래 이름이 감지되거나
 *    파일로 불러와질 때 자동으로 사용자가 지정한 이름으로 바꿔줍니다.
 *    ("다음에도 기억"을 선택하지 않은 단순 1회성 이름 수정은 규칙에 저장하지 않습니다.)
 * ============================================================================
 */
import { LedgerTransaction, MerchantNameMapping } from '../types/ledger';
import { inferCategory } from './kakaoBankParser';

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * 저장된 매핑 규칙에서 `rawName`에 대응하는 치환 이름을 찾습니다.
 * 일치하는 규칙이 없으면 원래 이름을 그대로 반환합니다.
 */
export function resolveMappedMerchantName(
  rawName: string,
  mappings: MerchantNameMapping[]
): string {
  const key = normalizeKey(rawName);
  if (!key) return rawName;
  const found = mappings.find((m) => normalizeKey(m.fromName) === key);
  return found ? found.toName : rawName;
}

/**
 * 새로운 "다음에도 기억" 이름 매핑을 추가하거나 기존 규칙을 갱신합니다.
 * - `fromName`과 `toName`이 공백 제외 동일하면 규칙을 생성하지 않습니다.
 * - 이전에 다른 이름을 거쳐 바뀐 이름(`prev.toName === fromName`)이 있으면 연쇄 갱신합니다.
 */
export function upsertMerchantMapping(
  mappings: MerchantNameMapping[],
  fromName: string,
  toName: string
): MerchantNameMapping[] {
  const cleanFrom = fromName.trim();
  const cleanTo = toName.trim();
  if (!cleanFrom || !cleanTo || normalizeKey(cleanFrom) === normalizeKey(cleanTo)) {
    return mappings;
  }

  const now = Date.now();
  const fromKey = normalizeKey(cleanFrom);
  let replacedExisting = false;

  const updated = mappings.map((m) => {
    if (normalizeKey(m.fromName) === fromKey) {
      replacedExisting = true;
      return { ...m, toName: cleanTo, updatedAt: now };
    }
    if (normalizeKey(m.toName) === fromKey) {
      return { ...m, toName: cleanTo, updatedAt: now };
    }
    return m;
  });

  if (replacedExisting) return updated;

  return [
    {
      id: `map_${now}_${Math.random().toString(36).slice(2, 6)}`,
      fromName: cleanFrom,
      toName: cleanTo,
      updatedAt: now,
    },
    ...updated,
  ];
}

/**
 * 불러온 거래 목록에 저장된 "다음에도 기억" 이름 매핑 규칙을 적용합니다.
 */
export function applyMappingsToTransactions(
  items: LedgerTransaction[],
  mappings: MerchantNameMapping[]
): LedgerTransaction[] {
  if (mappings.length === 0) return items;
  return items.map((tx) => {
    const mappedTitle = resolveMappedMerchantName(tx.title, mappings);
    if (mappedTitle === tx.title) return tx;
    return {
      ...tx,
      title: mappedTitle,
      category:
        tx.category === '기타'
          ? inferCategory(mappedTitle, tx.type)
          : tx.category,
    };
  });
}
