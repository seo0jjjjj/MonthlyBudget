/**
 * ============================================================================
 * [유틸리티] 카테고리 아이콘 레지스트리 및 커스텀 RGB 렌더러 (categoryIcons.tsx)
 * ============================================================================
 * 1. 존재 이유:
 *    기본 카테고리 8종과 사용자가 동적으로 생성하는 커스텀 태그(100+종 아이콘 중 택1)를
 *    홈·내역·달력·상세 모달 어디서나 동일한 모양과 색상으로 일관 렌더링하기 위해 분리했다.
 * 2. 담당 역할 및 책임:
 *    - 태그 생성 모달(`AddTagModal`)에 공급할 아이콘 목록(`TAG_ICON_OPTIONS`)과 검색 키워드 관리
 *    - `iconKey` → React 컴포넌트 O(1) 조회 테이블(`TAG_ICON_MAP`) 제공
 *    - 거래 행에서 카테고리명을 받아 커스텀 태그 우선 → 기본 카테고리 폴백 순으로 JSX 반환
 * 3. 설계 의도 (왜 JSX 컴포넌트를 직렬화 저장하지 않는가?):
 *    React 컴포넌트 함수 자체는 `localStorage`에 JSON으로 저장할 수 없다.
 *    따라서 `CustomCategoryTag`에는 문자열 `iconKey`만 저장하고, 렌더링 시점에 `TAG_ICON_MAP`을 통해
 *    실제 Lucide 아이콘 컴포넌트로 역직렬화(Hydration)하는 레지스트리 패턴을 사용한다.
 * ============================================================================
 */
import React from 'react';
import {
  Activity,
  Apple,
  Baby,
  Banana,
  Bandage,
  Banknote,
  Bath,
  Bed,
  Beef,
  Beer,
  Bell,
  Bike,
  Bird,
  BookOpen,
  Box,
  Briefcase,
  Building,
  Building2,
  Bus,
  BusFront,
  Cake,
  CakeSlice,
  Calculator,
  Calendar,
  Camera,
  Candy,
  Car,
  CarFront,
  Carrot,
  Cat,
  Cherry,
  Clapperboard,
  Clock,
  Coffee,
  Coins,
  Compass,
  Cookie,
  CreditCard,
  Croissant,
  Crown,
  CupSoda,
  Dog,
  Droplet,
  Dumbbell,
  Egg,
  Film,
  Fish,
  FishSymbol,
  Flame,
  Flower2,
  Footprints,
  Fuel,
  Gamepad2,
  Gem,
  Gift,
  Glasses,
  GraduationCap,
  Hammer,
  Headphones,
  Heart,
  HeartPulse,
  Home,
  Hospital,
  House,
  IceCreamCone,
  Key,
  Lamp,
  Landmark,
  Laptop,
  Lock,
  type LucideIcon,
  Luggage,
  MapPin,
  Martini,
  Medal,
  Milk,
  Monitor,
  Mountain,
  Music,
  Navigation,
  NotebookPen,
  Package,
  Paintbrush,
  ParkingCircle,
  PawPrint,
  Pencil,
  Phone,
  PiggyBank,
  Pill,
  Pizza,
  Plane,
  PlaneTakeoff,
  Popcorn,
  Printer,
  Receipt,
  Salad,
  Sandwich,
  Scissors,
  ShieldCheck,
  Ship,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Smile,
  Sofa,
  Soup,
  Sparkles,
  Speaker,
  Star,
  Stethoscope,
  Store,
  Sun,
  Syringe,
  Tag,
  Tags,
  Tent,
  Thermometer,
  Ticket,
  Train,
  TrainFront,
  TramFront,
  Trash2,
  Trees,
  TrendingUp,
  Trophy,
  Tv,
  Umbrella,
  User,
  Users,
  Utensils,
  UtensilsCrossed,
  Wallet,
  Watch,
  Wifi,
  Wine,
  Wrench,
  Zap,
} from 'lucide-react';
import { CustomCategoryTag, TransactionCategory } from '../types/ledger';

export interface TagIconOption {
  key: string;
  label: string;
  Icon: LucideIcon;
}

export const TAG_ICON_OPTIONS: TagIconOption[] = [
  // 음식 & 외식
  { key: 'Utensils', label: '식사 외식 밥', Icon: Utensils },
  { key: 'UtensilsCrossed', label: '레스토랑 식비', Icon: UtensilsCrossed },
  { key: 'Soup', label: '국밥 찌개 국물', Icon: Soup },
  { key: 'Pizza', label: '피자 야식', Icon: Pizza },
  { key: 'Salad', label: '샐러드 다이어트', Icon: Salad },
  { key: 'Sandwich', label: '샌드위치 브런치', Icon: Sandwich },
  { key: 'Beef', label: '고기 회식', Icon: Beef },
  { key: 'Fish', label: '생선 회', Icon: Fish },
  { key: 'Egg', label: '식재료 계란', Icon: Egg },
  { key: 'Apple', label: '과일 마트', Icon: Apple },
  { key: 'Banana', label: '과일 간식', Icon: Banana },
  { key: 'Carrot', label: '채소 장보기', Icon: Carrot },
  { key: 'Cherry', label: '디저트 과일', Icon: Cherry },
  { key: 'Cookie', label: '쿠키 간식', Icon: Cookie },
  { key: 'Cake', label: '케이크 기념일', Icon: Cake },
  { key: 'CakeSlice', label: '조각케이크 디저트', Icon: CakeSlice },
  { key: 'IceCreamCone', label: '아이스크림', Icon: IceCreamCone },
  { key: 'Croissant', label: '빵 베이커리', Icon: Croissant },
  { key: 'Coffee', label: '커피 카페', Icon: Coffee },
  { key: 'CupSoda', label: '음료 테이크아웃', Icon: CupSoda },
  { key: 'Milk', label: '우유 유제품', Icon: Milk },
  { key: 'Beer', label: '맥주 술모임', Icon: Beer },
  { key: 'Wine', label: '와인 주류', Icon: Wine },
  { key: 'Martini', label: '칵테일 바', Icon: Martini },
  { key: 'Popcorn', label: '팝콘 영화간식', Icon: Popcorn },
  { key: 'Candy', label: '사탕 군것질', Icon: Candy },

  // 쇼핑 & 패션 & 선물
  { key: 'ShoppingBag', label: '쇼핑 백화점', Icon: ShoppingBag },
  { key: 'ShoppingCart', label: '마트 장보기', Icon: ShoppingCart },
  { key: 'ShoppingBasket', label: '식료품 장바구니', Icon: ShoppingBasket },
  { key: 'Store', label: '편의점 가게', Icon: Store },
  { key: 'Tag', label: '할인 쇼핑', Icon: Tag },
  { key: 'Tags', label: '태그 의류', Icon: Tags },
  { key: 'Shirt', label: '옷 패션', Icon: Shirt },
  { key: 'Watch', label: '시계 잡화', Icon: Watch },
  { key: 'Glasses', label: '안경 렌즈', Icon: Glasses },
  { key: 'Gem', label: '액세서리 주얼리', Icon: Gem },
  { key: 'Crown', label: '프리미엄 멤버십', Icon: Crown },
  { key: 'Scissors', label: '미용 헤어', Icon: Scissors },
  { key: 'Sparkles', label: '뷰티 화장품', Icon: Sparkles },
  { key: 'Gift', label: '선물 경조사', Icon: Gift },
  { key: 'Package', label: '택배 온라인쇼핑', Icon: Package },
  { key: 'Box', label: '배송 정기배송', Icon: Box },
  { key: 'Ticket', label: '티켓 공연 영화', Icon: Ticket },

  // 교통 & 차량 & 여행
  { key: 'BusFront', label: '버스 대중교통', Icon: BusFront },
  { key: 'Bus', label: '시외버스 셔틀', Icon: Bus },
  { key: 'TramFront', label: '지하철 트램', Icon: TramFront },
  { key: 'TrainFront', label: '기차 KTX', Icon: TrainFront },
  { key: 'Train', label: '철도 열차', Icon: Train },
  { key: 'CarFront', label: '택시 자동차', Icon: CarFront },
  { key: 'Car', label: '자가용 차량', Icon: Car },
  { key: 'Fuel', label: '주유 기름값', Icon: Fuel },
  { key: 'ParkingCircle', label: '주차비', Icon: ParkingCircle },
  { key: 'Bike', label: '자전거 따릉이', Icon: Bike },
  { key: 'Footprints', label: '산책 도보', Icon: Footprints },
  { key: 'Plane', label: '비행기 항공권', Icon: Plane },
  { key: 'PlaneTakeoff', label: '해외여행 출국', Icon: PlaneTakeoff },
  { key: 'Luggage', label: '여행 캐리어', Icon: Luggage },
  { key: 'Ship', label: '선박 크루즈', Icon: Ship },
  { key: 'Tent', label: '캠핑 숙박', Icon: Tent },
  { key: 'Mountain', label: '등산 야외', Icon: Mountain },
  { key: 'MapPin', label: '위치 데이트', Icon: MapPin },
  { key: 'Navigation', label: '네비 이동', Icon: Navigation },
  { key: 'Compass', label: '탐험 여행', Icon: Compass },

  // 의료 & 건강 & 운동
  { key: 'HeartPulse', label: '건강검진 심박', Icon: HeartPulse },
  { key: 'Heart', label: '건강 관심', Icon: Heart },
  { key: 'Stethoscope', label: '병원 진료', Icon: Stethoscope },
  { key: 'Hospital', label: '의료 병원', Icon: Hospital },
  { key: 'Pill', label: '약국 영양제', Icon: Pill },
  { key: 'Syringe', label: '주사 예방접종', Icon: Syringe },
  { key: 'Thermometer', label: '진단 체온', Icon: Thermometer },
  { key: 'Bandage', label: '상비약 치료', Icon: Bandage },
  { key: 'Dumbbell', label: '헬스 운동', Icon: Dumbbell },
  { key: 'Activity', label: '피트니스 러닝', Icon: Activity },
  { key: 'Trophy', label: '취미 대회', Icon: Trophy },
  { key: 'Medal', label: '성취 보상', Icon: Medal },
  { key: 'Flame', label: '열정 다이어트', Icon: Flame },

  // 주거 & 공과금 & 생활
  { key: 'Home', label: '월세 주거', Icon: Home },
  { key: 'House', label: '집 관리비', Icon: House },
  { key: 'Building', label: '오피스텔 관리', Icon: Building },
  { key: 'Building2', label: '회사 건물', Icon: Building2 },
  { key: 'Bed', label: '숙박 호텔 침구', Icon: Bed },
  { key: 'Sofa', label: '가구 인테리어', Icon: Sofa },
  { key: 'Lamp', label: '조명 생활용품', Icon: Lamp },
  { key: 'Bath', label: '욕실 세면', Icon: Bath },
  { key: 'Wrench', label: '수리 정비', Icon: Wrench },
  { key: 'Hammer', label: '집수리 DIY', Icon: Hammer },
  { key: 'Paintbrush', label: '인테리어 취미', Icon: Paintbrush },
  { key: 'Trash2', label: '쓰레기봉투 청소', Icon: Trash2 },
  { key: 'Zap', label: '전기세 공과금', Icon: Zap },
  { key: 'Droplet', label: '수도세 정수기', Icon: Droplet },
  { key: 'Wifi', label: '인터넷 와이파이', Icon: Wifi },
  { key: 'Key', label: '보증금 열쇠', Icon: Key },
  { key: 'Lock', label: '보안 보험', Icon: Lock },

  // 디지털 & 구독 & 엔터테인먼트 & 학습
  { key: 'Smartphone', label: '통신비 휴대폰', Icon: Smartphone },
  { key: 'Phone', label: '전화 요금', Icon: Phone },
  { key: 'Laptop', label: '노트북 IT', Icon: Laptop },
  { key: 'Monitor', label: '컴퓨터 작업', Icon: Monitor },
  { key: 'Tv', label: 'OTT 넷플릭스 구독', Icon: Tv },
  { key: 'Headphones', label: '음악 스트리밍', Icon: Headphones },
  { key: 'Music', label: '음원 콘서트', Icon: Music },
  { key: 'Camera', label: '사진 카메라', Icon: Camera },
  { key: 'Speaker', label: '오디오 가전', Icon: Speaker },
  { key: 'Gamepad2', label: '게임 오락', Icon: Gamepad2 },
  { key: 'Film', label: '영화 스트리밍', Icon: Film },
  { key: 'Clapperboard', label: '영화관 문화생활', Icon: Clapperboard },
  { key: 'BookOpen', label: '도서 책 구독', Icon: BookOpen },
  { key: 'GraduationCap', label: '교육 강의 학원', Icon: GraduationCap },
  { key: 'Pencil', label: '문구 공부', Icon: Pencil },
  { key: 'NotebookPen', label: '메모 기록', Icon: NotebookPen },
  { key: 'Briefcase', label: '업무 비즈니스', Icon: Briefcase },
  { key: 'Printer', label: '인쇄 사무용품', Icon: Printer },

  // 반려동물 & 가족 & 자연
  { key: 'Dog', label: '강아지 반려견', Icon: Dog },
  { key: 'Cat', label: '고양이 반려묘', Icon: Cat },
  { key: 'PawPrint', label: '반려동물 펫', Icon: PawPrint },
  { key: 'Bird', label: '새 펫', Icon: Bird },
  { key: 'FishSymbol', label: '물고기 수족관', Icon: FishSymbol },
  { key: 'Flower2', label: '꽃 화분 기념', Icon: Flower2 },
  { key: 'Trees', label: '공원 나들이', Icon: Trees },
  { key: 'Sun', label: '휴가 야외', Icon: Sun },
  { key: 'Umbrella', label: '보험 비', Icon: Umbrella },
  { key: 'Baby', label: '육아 아이', Icon: Baby },
  { key: 'Users', label: '모임 가족 회비', Icon: Users },
  { key: 'User', label: '개인 자기계발', Icon: User },
  { key: 'Smile', label: '기분 취미', Icon: Smile },
  { key: 'Star', label: '즐겨찾기 위시', Icon: Star },
  { key: 'Bell', label: '정기결제 알림', Icon: Bell },
  { key: 'Calendar', label: '정기지출 일정', Icon: Calendar },
  { key: 'Clock', label: '구독 정기', Icon: Clock },

  // 금융 & 저축 & 정산
  { key: 'CreditCard', label: '카드대금 할부', Icon: CreditCard },
  { key: 'Banknote', label: '현금 용돈', Icon: Banknote },
  { key: 'Coins', label: '잔돈 동전', Icon: Coins },
  { key: 'Wallet', label: '지갑 생활비', Icon: Wallet },
  { key: 'PiggyBank', label: '저축 적금', Icon: PiggyBank },
  { key: 'Landmark', label: '은행 세금 대출', Icon: Landmark },
  { key: 'Receipt', label: '영수증 세금', Icon: Receipt },
  { key: 'Calculator', label: '정산 계좌', Icon: Calculator },
  { key: 'TrendingUp', label: '투자 주식', Icon: TrendingUp },
  { key: 'ShieldCheck', label: '보험 안전', Icon: ShieldCheck },
];

/**
 * `iconKey`로 아이콘 컴포넌트를 O(1) 상수 시간에 찾기 위한 룩업 딕셔너리.
 * 거래 목록 수백 건을 렌더링할 때마다 `TAG_ICON_OPTIONS.find()`를 선형 탐색하는 비용을 없애기 위해
 * 모듈 로딩 시점에 `Object.fromEntries`로 해시 맵을 1회 구축해 둔다.
 */
export const TAG_ICON_MAP: Record<string, LucideIcon> = Object.fromEntries(
  TAG_ICON_OPTIONS.map((item) => [item.key, item.Icon])
);

/** `{ r, g, b }` 구조체를 CSS `style` 속성에서 바로 쓸 수 있는 `rgb(...)` 문자열로 직렬화한다. */
export function rgbToCss(rgb: { r: number; g: number; b: number }): string {
  return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
}

/**
 * [아이콘 통합 렌더러]
 * 1. 해결하려는 문제: 기본 카테고리인지 사용자가 추가한 커스텀 태그인지 호출부가 신경 쓰지 않고
 *    `category` 이름만 넘기면 알맞은 아이콘과 색상이 출력되도록 추상화한다.
 * 2. 우선순위:
 *    - 1순위: `customTags`에서 이름이 일치하는 태그가 있으면 사용자 지정 `rgb` 인라인 색상과 `TAG_ICON_MAP` 아이콘 사용
 *      (만약 과거 버전 키이거나 유실된 키라면 기본 `Tag` 아이콘으로 안전하게 폴백)
 *    - 2순위: 기본 8종 카테고리별 고정 SVG / Lucide 아이콘과 의미 색상 반환
 */
export function renderCategoryIcon(
  category: TransactionCategory,
  customTags: CustomCategoryTag[] = [],
  className = 'w-4 h-4'
) {
  const custom = customTags.find((t) => t.name === category);
  if (custom) {
    const CustomIcon = TAG_ICON_MAP[custom.iconKey] ?? Tag;
    return (
      <CustomIcon
        className={className}
        strokeWidth={2}
        style={{ color: rgbToCss(custom.rgb) }}
      />
    );
  }

  switch (category) {
    case '식비':
      return <Utensils className={`${className} text-emerald-600`} strokeWidth={2} />;
    case '카페/간식':
      return (
        <svg className={`${className} text-amber-600`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M18 8h1a4 4 0 010 8h-1M2 8h16v9a4 4 0 01-4 4H6a4 4 0 01-4-4V8zM6 1v3M10 1v3M14 1v3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case '편의점':
      return (
        <svg className={`${className} text-blue-600`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case '쇼핑':
      return (
        <svg className={`${className} text-purple-600`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case '교통':
      return <BusFront className={`${className} text-sky-600`} strokeWidth={2} />;
    case '의료/건강':
      return <HeartPulse className={`${className} text-rose-600`} strokeWidth={2} />;
    case '급여/수입':
      return (
        <svg className={`${className} text-emerald-700`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg className={`${className} text-slate-600`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}
