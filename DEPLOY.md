# 배포 가이드

이 앱은 **프론트엔드(Next.js)** 와 **백엔드(FastAPI + ML 모델)** 로 구성됩니다.

---

## 구조

```
프론트엔드 → Vercel (무료)
백엔드     → Railway (GPU 유료) 또는 자체 서버
```

백엔드는 Demucs(음원 분리)와 Basic Pitch(MIDI 변환) ML 모델을 사용합니다.
GPU 없이도 동작하지만 처리 시간이 수십 배 느려집니다.

---

## 1단계: 백엔드 배포 (Railway)

### Railway 계정 준비
1. [railway.app](https://railway.app) 가입
2. New Project → Deploy from GitHub repo 선택
3. 이 저장소 연결 후 **backend** 디렉터리 선택
4. GPU가 필요하면 Settings → Resources → GPU 추가

### Railway 환경변수 설정
| 변수 | 값 |
|------|----|
| `PORT` | `8000` |
| `PYTHONUNBUFFERED` | `1` |

### 배포 후 확인
- Railway 대시보드에서 도메인 확인 (예: `https://your-app.railway.app`)
- `https://your-app.railway.app/docs` 접속해 API 문서 확인

> 최초 빌드는 PyTorch + Demucs 이미지 크기(~5GB) 때문에 10~20분 소요됩니다.

---

## 2단계: 프론트엔드 배포 (Vercel)

### Vercel 계정 준비
1. [vercel.com](https://vercel.com) 가입 (GitHub 연동)
2. New Project → Import Git Repository

### 프로젝트 설정
- **Root Directory**: `frontend`
- **Framework Preset**: Next.js (자동 감지)

### Vercel 환경변수 설정
| 변수 | 값 |
|------|----|
| `NEXT_PUBLIC_API_URL` | Railway에서 발급된 백엔드 URL |

예시: `https://music-transcriber-backend.railway.app`

### 배포
- Deploy 버튼 클릭 → 자동 빌드 후 `https://your-app.vercel.app` 도메인 발급

---

## 대안: Docker로 단일 서버에 배포

VPS(AWS EC2, GCP, DigitalOcean 등)에서 직접 운영하는 경우:

```bash
# 저장소 클론
git clone https://github.com/your-repo/music-transcriber.git
cd music-transcriber

# 백엔드 URL을 실제 서버 IP/도메인으로 설정
NEXT_PUBLIC_API_URL=http://your-server-ip:8000 \
  docker-compose -f docker-compose.prod.yml up -d --build
```

- 프론트엔드: `http://your-server-ip:3002`
- 백엔드 API: `http://your-server-ip:8000`

GPU 서버 권장 사양: NVIDIA T4 이상, RAM 16GB 이상

---

## 비용 참고

| 서비스 | 비용 |
|--------|------|
| Vercel (프론트엔드) | 무료 |
| Railway CPU만 (느림) | ~$5/월 |
| Railway GPU (T4) | ~$0.000617/GPU초 ≈ 사용량 기반 |
| AWS EC2 g4dn.xlarge | ~$0.526/시간 |

---

## CORS 설정

백엔드 `main.py`의 CORS는 현재 모든 오리진 허용(`*`) 상태입니다.
프로덕션에서는 아래와 같이 Vercel 도메인만 허용하는 것을 권장합니다:

```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://your-app.vercel.app"],
    allow_methods=["*"],
    allow_headers=["*"],
)
```
