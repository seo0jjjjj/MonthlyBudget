/**
 * ============================================================================
 * [타입 선언] officecrypto-tool 앰비언트 모듈 선언 (officecrypto-tool.d.ts)
 * ============================================================================
 * 1. 존재 이유:
 *    백엔드(server.ts)에서 비밀번호가 걸린 카카오뱅크/은행 엑셀 파일을 복호화하기 위해
 *    `officecrypto-tool` 라이브러리를 사용하는데, 이 패키지는 공식 TypeScript 타입 정의(@types)를
 *    제공하지 않는다.
 * 2. 미사용 시 문제점:
 *    TypeScript(`tsc --noEmit`) 컴파일 단계에서 "모듈의 선언 파일을 찾을 수 없음(TS7016)" 오류가 발생해
 *    빌드가 실패하거나 `any`로 암묵적 우회해야 하는 문제가 생긴다.
 * 3. 설계 의도:
 *    `declare module` 문법으로 최소한의 정확한 함수 시그니처(`isEncrypted`, `decrypt`, `encrypt`)만
 *    컴파일러에게 알려주어 타입 안전성을 확보한다.
 * ============================================================================
 */
declare module 'officecrypto-tool' {
  export function isEncrypted(input: Buffer | Uint8Array): boolean;
  export function decrypt(
    input: Buffer | Uint8Array,
    options: { password: string }
  ): Promise<Buffer>;
  export function encrypt(
    input: Buffer | Uint8Array,
    options: { password: string }
  ): Promise<Buffer>;
}
