from datetime import date
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, model_validator


class WeatherRecord(BaseModel):

    model_config = ConfigDict(allow_inf_nan=False)

    city: Literal[
        "Lahore",
        "Karachi",
        "Islamabad",
        "Peshawar",
        "Quetta"
    ]

    date: date

    temperature_max: float | None
    temperature_min: float | None
    temperature_mean: float | None

    precipitation: float | None = Field(ge=0)
    rain: float | None = Field(ge=0)
    wind_speed_max: float | None = Field(ge=0)
    wind_gusts_max: float | None = Field(ge=0)

    @model_validator(mode="after")
    def validate_temperature(self):

        if (
            self.temperature_min is not None
            and self.temperature_max is not None
            and self.temperature_min > self.temperature_max
        ):
            raise ValueError(
                "Minimum temperature cannot exceed maximum temperature"
            )

        return self