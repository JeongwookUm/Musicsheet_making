# Music Transcriber — 개발 타임라인

## 2026-04-13

### 1단계 · 기타/베이스 타브악보 생성

**요청:** 기타와 베이스 스템을 일반 오선지 대신 타브악보(TAB) MusicXML로 출력

**구현 내용 (`backend/services/notation.py`)**

- `midi_to_tab_musicxml()` 함수 신규 작성
- 기타 튜닝: E2 A2 D3 G3 B3 E4 (MIDI: 40, 45, 50, 55, 59, 64)
- 베이스 튜닝: E1 A1 D2 G2 (MIDI: 28, 33, 38, 43)
- `<clef><sign>TAB</sign></clef>` + `<staff-details>` + `<staff-tuning>` 삽입
- `_best_fret()` 알고리즘: 각 음의 MIDI 피치 → (string, fret) 변환, 낮은 프렛 우선

**라우팅 (`backend/main.py`)**

```
guitar / bass → midi_to_tab_musicxml()
기타 스템    → midi_to_musicxml()
```

**프론트엔드 (`frontend/components/StemCard.tsx`)**

- 버튼 레이블: guitar/bass → `타브악보`, drums → `드럼악보`, 나머지 → `악보`

---

### 2단계 · OSMD 렌더링 오류 수정

**증상:** 브라우저 콘솔에서 두 가지 오류 발생

```
VexFlow RuntimeError: BadArguments — no note in TAB context
TypeError: Cannot read properties of undefined (reading 'setTuplet')
```

**원인 분석**

| 오류 | 원인 |
|------|------|
| VexFlow RuntimeError | TAB 클레프 컨텍스트에서 `<technical><string><fret>` 없는 음표 |
| setTuplet crash | music21이 출력한 `<time-modification>` / `<tuplet>` 요소 → OSMD 1.8.8 `finalizeTuplets()` 버그 |
| OSMD 렌더 실패 | TAB 클레프에서도 `<key>` 요소 필수 (OSMD 요구사항) |
| MusicXML 순서 위반 | music21 출력: divisions→time→clef, 스펙: divisions→key→time→clef→staff-details |

**수정 사항**

1. **`_best_fret_always()`** 추가  
   - 범위 내 포지션 없을 경우 옥타브 전치(±12, ±24) 시도  
   - 최후 수단: 가장 낮은 현 개방현(fret 0) 반환  
   - TAB 컨텍스트에서 fret 없는 음표가 생기지 않도록 보장

2. **`_strip_tuplets()`** 추가  
   - 모든 `<note>` 요소에서 `<time-modification>`, `<tuplet>` 제거  
   - 음표 길이는 유지, 투플렛 브래킷 표시만 제거

3. **`<attributes>` 블록 재조립**  
   - 기존 자식 요소 전체 제거 후 순서대로 재삽입  
   - `<key><fifths>0</fifths></key>` 강제 주입

4. **`staff-tuning` 라인 번호 수정**  
   - MusicXML 스펙: line 1 = 가장 낮은 현  
   - `enumerate(reversed(string_tuning))` 으로 수정

---

### 3단계 · 드럼 전용 악보 구현

**요청:** 드럼 스템을 오선지(G 클레프) 대신 드럼 전용 악보로 변경

**구현 내용 (`backend/services/notation.py`)**

- `midi_to_drum_musicxml()` 함수 신규 작성
- 기존 `<clef>` 제거 후 `<sign>percussion</sign>` 교체
- MIDI E4(64) 이상 음표 → `<notehead>x</notehead>` 추가 (심벌즈/하이햇 구분)
- 투플렛 스트리핑 동일 적용

**라우팅 업데이트 (`backend/main.py`)**

```
guitar / bass → midi_to_tab_musicxml()
drums        → midi_to_drum_musicxml()
나머지        → midi_to_musicxml()
```

---

### 4단계 · 코드 정리 (Deslop)

**중복 제거**

- `_note_midi_from_xml()` 헬퍼 함수 추출  
  → `midi_to_tab_musicxml()`과 `midi_to_drum_musicxml()` 양쪽에서 공유

**`StemCard.tsx` 정리**

- 불필요한 IIFE 제거, 변수 섀도잉 해소
- `sheetLabel` 삼항 표현식으로 단순화

**`SheetMusicViewer.tsx`**

- `.catch()` 핸들러에 `console.error('[OSMD] render error:', err)` 추가 (디버깅 용이성)

---

### 5단계 · 검증 (Ralph PRD)

**PRD 스토리 5개 전체 통과**

| ID | 스토리 | 결과 |
|----|--------|------|
| US-001 | Guitar TAB MusicXML 구조 검증 | ✅ TAB=True, key=True, frets=1824, tmod=0 |
| US-002 | Bass TAB MusicXML 구조 검증 | ✅ TAB=True, lines=4, frets=761, tmod=0 |
| US-003 | 드럼 MusicXML 퍼커션 클레프 | ✅ perc=True, tmod=0, xhead=1 |
| US-004 | 백엔드 라우팅 정확성 | ✅ main.py 라우팅 확인 |
| US-005 | 프론트엔드 레이블 정확성 | ✅ StemCard.tsx 레이블 확인 |

**아키텍트 검토:** 승인

---

### 최종 상태

- Docker 컨테이너 재빌드 및 실행 중
- 테스트 Job ID: `8521225a-7fc1-4ef8-afaa-0beeb046c047`
  - `guitar.musicxml`: TAB 클레프, 1824개 프렛 포지션
  - `bass.musicxml`: TAB 클레프, 761개 프렛 포지션
  - `drums.musicxml`: 퍼커션 클레프, X 노트헤드 포함

---

## 변경 파일 요약

| 파일 | 변경 내용 |
|------|-----------|
| `backend/services/notation.py` | 전면 재작성 — TAB/드럼 MusicXML 생성 + OSMD 크래시 수정 |
| `backend/main.py` | 스템별 라우팅 추가, 예외 로깅 개선 |
| `frontend/components/StemCard.tsx` | 악보 레이블 3종 분기, 코드 정리 |
| `frontend/components/SheetMusicViewer.tsx` | OSMD 에러 콘솔 로깅 추가 |
| `.omc/prd.json` | Ralph PRD — 5개 스토리 passes: true |
