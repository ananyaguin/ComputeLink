from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

DEVICE_TYPES = {"desktop", "mobile", "tablet", "unknown"}


class SessionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default="ComputeLink session", max_length=60)
    description: str = Field(default="", max_length=160)


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    heartbeat_interval_s: float = Field(ge=1, le=30)
    heartbeat_timeout_s: float = Field(ge=3, le=180)
    lease_s: float = Field(ge=1, le=300)
    join_token_ttl_hours: int = Field(ge=1, le=168)
    max_chunk: int = Field(ge=1_000, le=2_000_000)
    max_tasks_per_job: int = Field(ge=1, le=500)
    benchmark_iters: int = Field(ge=10_000, le=2_000_000)
    max_inflight: int = Field(ge=1, le=4)

    @model_validator(mode="after")
    def timeout_covers_three_beats(self):
        if self.heartbeat_timeout_s < self.heartbeat_interval_s * 3:
            raise ValueError("heartbeat timeout must cover at least 3 intervals")
        return self


class CapabilityIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hardware_concurrency: int | None = Field(default=None, ge=1, le=256)
    device_memory_gb: float | None = Field(default=None, ge=0, le=512)
    benchmark_ms: float | None = Field(default=None, ge=0, le=120_000)
    last_task_ms: float | None = Field(default=None, ge=0, le=600_000)
    user_agent: str | None = Field(default=None, max_length=300)
    browser: str | None = Field(default=None, max_length=40)
    device_type: str | None = Field(default=None, max_length=16)

    @field_validator("device_type")
    @classmethod
    def known_device(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in DEVICE_TYPES:
            raise ValueError("unsupported device type")
        return value


class JoinIn(CapabilityIn):
    token: str = Field(min_length=10, max_length=200)
    display_name: str = Field(default="", max_length=40)


class JobCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=60)
    kind: str = "hash_chain"
    total_units: int | None = Field(default=None, ge=1, le=100_000_000)
    chunk_size: int | None = Field(default=None, ge=1, le=2_000_000)
    width: int | None = Field(default=None, ge=48, le=4096)
    height: int | None = Field(default=None, ge=48, le=4096)
    max_iter: int | None = Field(default=None, ge=16, le=200)
    tiles: int | None = Field(default=None, ge=1, le=500)
    zoom: int | None = Field(default=None, ge=1, le=16)
    quality: str | None = Field(default=None, max_length=16)

    @field_validator("kind")
    @classmethod
    def known_kind(cls, value: str) -> str:
        if value not in {"hash_chain", "mandelbrot"}:
            raise ValueError("unsupported job kind")
        return value

    @field_validator("quality")
    @classmethod
    def known_quality(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value not in {"draft", "standard", "fine"}:
            raise ValueError("unsupported rendering quality")
        return value

    @model_validator(mode="after")
    def fields_for_kind(self):
        if self.kind == "hash_chain":
            if self.total_units is None or self.chunk_size is None:
                raise ValueError("hash chain jobs need total_units and chunk_size")
        elif self.width is None or self.height is None or self.max_iter is None or self.tiles is None:
            raise ValueError("mandelbrot jobs need width, height, max_iter, and tiles")
        return self


class ProgressIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: str = Field(min_length=8, max_length=32)
    lease_token: str = Field(min_length=8, max_length=80)
    fraction: float = Field(default=0, ge=0, le=1)


class ResultIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: str = Field(min_length=8, max_length=32)
    lease_token: str = Field(min_length=8, max_length=80)
    value: int = Field(ge=0, le=4_294_967_295)
    elapsed_ms: float = Field(ge=0, le=600_000)
    pixels: str | None = Field(default=None, max_length=250_000)


class DisconnectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    worker_id: str = Field(min_length=8, max_length=32)


class ReleaseIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: str = Field(min_length=8, max_length=32)
    lease_token: str = Field(min_length=8, max_length=80)
