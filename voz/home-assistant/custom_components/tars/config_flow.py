# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
"""Configuración de TARS: la dirección del dashboard y un token con el permiso «Altavoz de casa»."""

from __future__ import annotations

from typing import Any

import aiohttp
import voluptuous as vol

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import CONF_TOKEN, CONF_URL, DOMAIN

SCHEMA = vol.Schema(
    {
        vol.Required(CONF_URL, default="https://"): str,
        vol.Required(CONF_TOKEN): str,
    }
)


class TarsConfigFlow(ConfigFlow, domain=DOMAIN):
    """Pide la dirección y el token y comprueba que funcionan."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            url = user_input[CONF_URL].strip().rstrip("/")
            token = user_input[CONF_TOKEN].strip()
            session = async_get_clientsession(self.hass)
            try:
                async with session.get(
                    f"{url}/api/v1",
                    headers={"Authorization": f"Bearer {token}"},
                    timeout=aiohttp.ClientTimeout(total=15),
                ) as resp:
                    data = await resp.json(content_type=None)
                    if resp.status == 401:
                        errors["base"] = "invalid_auth"
                    elif resp.status != 200 or not isinstance(data, dict):
                        errors["base"] = "cannot_connect"
                    elif "assist" not in (data.get("token") or {}).get("scopes", []):
                        errors["base"] = "missing_scope"
            except (aiohttp.ClientError, TimeoutError, ValueError):
                errors["base"] = "cannot_connect"

            if not errors:
                await self.async_set_unique_id(url)
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title="TARS", data={CONF_URL: url, CONF_TOKEN: token})

        return self.async_show_form(step_id="user", data_schema=SCHEMA, errors=errors)
