/**
 * ============================================================================
 * [유틸리티] 고정결제(매월 반복) 자동 등록 규칙 매칭 및 처리 (autoRegisterRules.ts)
 * ============================================================================
 * 1. 이 모듈이 존재하는 이유:
 *    ChatGPT, 유튜브 프리미엄처럼 매달 동일한 상호와 금액으로 결제되는 항목을
 *    사용자가 1회 "다음부터 자동 등록"으로 지정해 두면, 이후 결제 알림이 감지되었을 때
 *    등록 모달을 띄우지 않고 즉시 원장에 기록한 뒤 안드로이드 상단 알림창으로 안내합니다.
 * ============================================================================
 */
import type { PendingDetectedItem } from '../components/KakaoDetectModal';
import {
  AutoRegisterRule,
  LedgerTransaction,
  MerchantNameMapping,
  TransactionCategory,
  TransactionType,
} from '../types/ledger';
import { inferCategory, isDuplicateTransaction } from './kakaoBankParser';
import { resolveMappedMerchantName } from './merchantMappings';

/** 상호명 비교를 위한 정규화 키(앞뒤 공백·연속 공백·대소문자 통일) */
export function normalizeAutoRegisterName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * 대기 중인 결제 항목이 활성화된 고정결제 규칙과 "동일한 이름 + 동일한 금액 + 동일한 유형"인지 판별합니다.
 */
export function matchesAutoRegisterRule(
  item: {
    merchant: string;
    originalMerchant?: string;
    amount: number;
    type?: TransactionType;
  },
  rule: AutoRegisterRule
): boolean {
  if (!rule.enabled) return false;
  if (item.amount <= 0 || item.amount !== rule.amount) return false;
  if ((item.type ?? 'EXPENSE') !== rule.type) return false;

  const candidateNames = new Set(
    [item.merchant, item.originalMerchant]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map(normalizeAutoRegisterName)
  );
  const ruleNames = [rule.merchantName, rule.originalMerchantName]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map(normalizeAutoRegisterName);

  return ruleNames.some((rn) => candidateNames.has(rn));
}

export function findMatchingAutoRegisterRule(
  item: {
    merchant: string;
    originalMerchant?: string;
    amount: number;
    type?: TransactionType;
  },
  rules: AutoRegisterRule[]
): AutoRegisterRule | undefined {
  return rules.find((rule) => matchesAutoRegisterRule(item, rule));
}

/**
 * 새로운 고정결제 자동 등록 규칙을 추가하거나(동일 상호+금액+유형 존재 시 활성화/카테고리 갱신) 반환합니다.
 */
export function upsertAutoRegisterRule(
  rules: AutoRegisterRule[],
  params: {
    merchantName: string;
    originalMerchantName?: string;
    amount: number;
    type: TransactionType;
    category: TransactionCategory;
  }
): AutoRegisterRule[] {
  const cleanMerchant = params.merchantName.trim();
  const cleanOrig = params.originalMerchantName?.trim();
  if (!cleanMerchant || params.amount <= 0) return rules;

  const now = Date.now();
  const existingIdx = rules.findIndex((rule) =>
    matchesAutoRegisterRule(
      {
        merchant: cleanMerchant,
        originalMerchant: cleanOrig,
        amount: params.amount,
        type: params.type,
      },
      { ...rule, enabled: true }
    )
  );

  if (existingIdx >= 0) {
    return rules.map((r, idx) =>
      idx === existingIdx
        ? {
            ...r,
            merchantName: cleanMerchant,
            originalMerchantName: cleanOrig || r.originalMerchantName,
            category: params.category,
            enabled: true,
          }
        : r
    );
  }

  return [
    {
      id: `autorule_${now}_${Math.random().toString(36).slice(2, 6)}`,
      merchantName: cleanMerchant,
      originalMerchantName:
        cleanOrig && normalizeAutoRegisterName(cleanOrig) !== normalizeAutoRegisterName(cleanMerchant)
          ? cleanOrig
          : undefined,
      amount: params.amount,
      type: params.type,
      category: params.category,
      enabled: true,
      createdAt: now,
    },
    ...rules,
  ];
}

export interface AutoRegisterProcessResult {
  remainingPending: PendingDetectedItem[];
  autoRegisteredTxs: LedgerTransaction[];
  matchedRuleIds: string[];
}

/**
 * 감지 대기열(`pendingItems`) 중 `autoRegisterRules`와 일치하는 항목을 분리하여
 * 중복 검증을 거친 뒤 즉시 원장용 `LedgerTransaction`으로 변환합니다.
 */
export function processAutoRegisterPendingItems(params: {
  pendingItems: PendingDetectedItem[];
  rules: AutoRegisterRule[];
  existingTransactions: LedgerTransaction[];
  merchantMappings: MerchantNameMapping[];
}): AutoRegisterProcessResult {
  const { pendingItems, rules, existingTransactions, merchantMappings } = params;
  if (pendingItems.length === 0 || rules.every((r) => !r.enabled)) {
    return {
      remainingPending: pendingItems,
      autoRegisteredTxs: [],
      matchedRuleIds: [],
    };
  }

  const remainingPending: PendingDetectedItem[] = [];
  const autoRegisteredTxs: LedgerTransaction[] = [];
  const matchedRuleIds: string[] = [];
  const nowTs = Date.now();

  pendingItems.forEach((item, idx) => {
    const matchedRule = findMatchingAutoRegisterRule(item, rules);
    if (!matchedRule || item.needsConfirmation) {
      remainingPending.push(item);
      return;
    }

    const txType: TransactionType = item.type ?? matchedRule.type;
    const mappedTitle = resolveMappedMerchantName(
      item.merchant || matchedRule.merchantName,
      merchantMappings
    );
    const finalTitle = mappedTitle.trim() || matchedRule.merchantName;
    const finalCategory: TransactionCategory =
      txType === 'INCOME'
        ? '급여/수입'
        : matchedRule.category || inferCategory(finalTitle, txType);

    const candidate: LedgerTransaction = {
      id: `auto_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      title: finalTitle,
      amount: item.amount,
      type: txType,
      category: finalCategory,
      timestampMillis: item.timestampMillis ?? nowTs + idx,
      source: item.source ?? 'KAKAOBANK_PUSH',
      dedupKey: item.dedupKey,
      mergedDedupKeys: item.mergedDedupKeys,
      memo: '고정결제 자동 등록',
    };

    const alreadyRecorded =
      isDuplicateTransaction(existingTransactions, candidate) ||
      isDuplicateTransaction(autoRegisteredTxs, candidate);

    if (!alreadyRecorded) {
      autoRegisteredTxs.push(candidate);
      matchedRuleIds.push(matchedRule.id);
    }
  });

  return {
    remainingPending,
    autoRegisteredTxs,
    matchedRuleIds,
  };
}
