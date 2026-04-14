@echo off
chcp 65001 > nul
echo ============================================
echo   Music Transcriber - 로컬 서버 시작
echo ============================================
echo.

cd /d "%~dp0"

echo [1/2] 백엔드 시작 중... (포트 8000)
start "Backend - FastAPI" cmd /k "cd backend && venv\Scripts\uvicorn.exe main:app --host 0.0.0.0 --port 8000 --reload"

echo 백엔드 준비 대기 중...
timeout /t 4 /nobreak > nul

echo [2/2] 프론트엔드 시작 중... (포트 3002)
start "Frontend - Next.js" cmd /k "cd frontend && npm run dev"

echo.
echo ============================================
echo   서버 시작 완료!
echo ============================================
echo.
echo   로컬 접속:  http://localhost:3002
echo.
echo   외부 공개하려면 새 터미널에서:
echo     ngrok http 3002
echo.
echo   ngrok 실행 후 표시되는 URL을
echo   누구에게나 공유하면 접속 가능합니다.
echo ============================================
pause
