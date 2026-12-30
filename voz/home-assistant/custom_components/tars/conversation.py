# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
"""El agente de conversación: lo que dices va al dashboard y la respuesta vuelve en streaming."""

from __future__ import annotations

from collections.abc import AsyncGenerator
import json
import logging
from typing import Literal

import aiohttp

from homeassistant.components import conversation
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import MATCH_ALL
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, device_registry as dr
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import CONF_TOKEN, CONF_URL, DOMAIN, TIMEOUT

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Crea el agente."""
    async_add_entities([TarsConversationEntity(entry)])


class TarsConversationEntity(conversation.ConversationEntity, conversation.AbstractConversationAgent):
    """TARS como agente de Assist."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_supports_streaming = True

    def __init__(self, entry: ConfigEntry) -> None:
        self.entry = entry
        self._attr_unique_id = entry.entry_id
        self._attr_device_info = dr.DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="TARS",
            manufacturer="Dashboard personal",
            model="Claude",
            entry_type=dr.DeviceEntryType.SERVICE,
        )

    @property
    def supported_languages(self) -> list[str] | Literal["*"]:
        return MATCH_ALL

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        conversation.async_set_agent(self.hass, self.entry, self)

    async def async_will_remove_from_hass(self) -> None:
        conversation.async_unset_agent(self.hass, self.entry)
        await super().async_will_remove_from_hass()

    def _device_name(self, device_id: str | None) -> str:
        """«Echo Show (Cocina)»: para que sepa desde dónde le hablas."""
        if not device_id:
            return ""
        device = dr.async_get(self.hass).async_get(device_id)
        if device is None:
            return ""
        name = device.name_by_user or device.name or ""
        if device.area_id and (area := ar.async_get(self.hass).async_get_area(device.area_id)):
            name = f"{name} ({area.name})" if name else area.name
        return name

    async def _async_handle_message(
        self,
        user_input: conversation.ConversationInput,
        chat_log: conversation.ChatLog,
    ) -> conversation.ConversationResult:
        url = self.entry.data[CONF_URL]
        token = self.entry.data[CONF_TOKEN]
        payload = {
            "text": user_input.text,
            "conversation_id": chat_log.conversation_id,
            "device": self._device_name(user_input.device_id),
        }

        async def stream() -> AsyncGenerator[conversation.AssistantContentDeltaDict]:
            yield {"role": "assistant"}
            session = async_get_clientsession(self.hass)
            said = False
            try:
                async with session.post(
                    f"{url}/api/v1/assist",
                    json=payload,
                    headers={"Authorization": f"Bearer {token}"},
                    timeout=aiohttp.ClientTimeout(total=TIMEOUT, sock_read=TIMEOUT),
                ) as resp:
                    if resp.status != 200:
                        try:
                            err = (await resp.json(content_type=None)).get("error")
                        except (ValueError, AttributeError):
                            err = None
                        _LOGGER.warning("TARS responde %s: %s", resp.status, err)
                        yield {"content": f"No puedo hablar con TARS: {err or resp.status}."}
                        return
                    async for raw in resp.content:
                        line = raw.decode("utf-8", "replace").strip()
                        if not line:
                            continue
                        try:
                            msg = json.loads(line)
                        except ValueError:
                            continue
                        if delta := msg.get("delta"):
                            said = True
                            yield {"content": delta}
                        elif err := msg.get("error"):
                            yield {"content": (" " if said else "") + err}
                            said = True
                        elif msg.get("done") and not said and msg.get("text"):
                            yield {"content": msg["text"]}
                            said = True
            except (aiohttp.ClientError, TimeoutError) as err:
                _LOGGER.warning("No llego a TARS: %s", err)
                yield {"content": ("… " if said else "") + "No llego a TARS ahora mismo."}

        async for _content in chat_log.async_add_delta_content_stream(self.entity_id, stream()):
            pass

        return conversation.async_get_result_from_chat_log(user_input, chat_log)
