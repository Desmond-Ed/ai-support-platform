from pathlib import Path

from app.core.config import Settings, _settings_env_files


def test_env_files_use_repo_then_service_and_real_environment_wins(
    monkeypatch, tmp_path: Path
):
    repo_root = tmp_path / "repo"
    ai_service_root = repo_root / "ai-service"
    config_file = ai_service_root / "app" / "core" / "config.py"
    config_file.parent.mkdir(parents=True)

    (repo_root / ".env").write_text(
        "ENV=test-root\nLLM_PROVIDER=openai\n", encoding="utf-8"
    )
    (ai_service_root / ".env").write_text(
        "LLM_PROVIDER=deepseek\n", encoding="utf-8"
    )
    outside_working_directory = tmp_path / "elsewhere"
    outside_working_directory.mkdir()
    monkeypatch.chdir(outside_working_directory)
    monkeypatch.delenv("ENV", raising=False)
    monkeypatch.delenv("LLM_PROVIDER", raising=False)

    env_files = _settings_env_files(config_file)
    settings = Settings(_env_file=env_files)

    assert env_files == (repo_root / ".env", ai_service_root / ".env")
    assert settings.ENV == "test-root"
    assert settings.LLM_PROVIDER == "deepseek"

    monkeypatch.setenv("LLM_PROVIDER", "openai-compatible")
    assert Settings(_env_file=env_files).LLM_PROVIDER == "openai-compatible"
