#!/usr/bin/env python
# -*- coding: utf-8 -*-

import argparse
import ctypes
import json
import os
import sys
import time
from ctypes import wintypes
from pathlib import Path

import pyautogui
import pyperclip
import win32con
import win32gui
import win32process
import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

from wechat_auto.clipboard import copy_files_to_clipboard

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SW_RESTORE = 9
WECHAT_EXECUTABLES = {"wechat.exe", "weixin.exe", "wechatappex.exe"}
WECHAT_WINDOW_CLASSES = {
    "qt51514qwindowicon",
    "chrome_widgetwin_0",
}

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
user32 = ctypes.WinDLL("user32", use_last_error=True)

kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel32.OpenProcess.restype = wintypes.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [
    wintypes.HANDLE,
    wintypes.DWORD,
    wintypes.LPWSTR,
    ctypes.POINTER(wintypes.DWORD),
]
kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
kernel32.CloseHandle.restype = wintypes.BOOL

user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.IsWindowEnabled.argtypes = [wintypes.HWND]
user32.IsWindowEnabled.restype = wintypes.BOOL

OCR_ENGINE = RapidOCR()


def hide_console_window():
    try:
        hwnd = kernel32.GetConsoleWindow()
        if hwnd:
            user32.ShowWindow(hwnd, 0)
    except Exception:
        pass


def get_process_image_path(pid: int) -> str:
    handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ""
    try:
        buffer_len = wintypes.DWORD(32768)
        buffer = ctypes.create_unicode_buffer(buffer_len.value)
        ok = kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(buffer_len))
        if not ok:
            return ""
        return buffer.value
    finally:
        kernel32.CloseHandle(handle)


def enum_top_windows():
    windows = []

    def callback(hwnd, _lparam):
        if not win32gui.IsWindow(hwnd):
            return True
        title = win32gui.GetWindowText(hwnd) or ""
        class_name = win32gui.GetClassName(hwnd) or ""
        _thread_id, pid = win32process.GetWindowThreadProcessId(hwnd)
        exe_path = get_process_image_path(pid)
        exe_name = Path(exe_path).name.lower() if exe_path else ""
        if not title and not class_name and exe_name not in WECHAT_EXECUTABLES:
            return True
        rect = win32gui.GetWindowRect(hwnd)
        windows.append(
            {
                "hwnd": int(hwnd),
                "title": title,
                "class_name": class_name,
                "pid": int(pid),
                "exe_path": exe_path,
                "rect": [int(rect[0]), int(rect[1]), int(rect[2]), int(rect[3])],
            }
        )
        return True

    win32gui.EnumWindows(callback, None)
    return windows


def get_window_info(hwnd: int) -> dict | None:
    if not win32gui.IsWindow(hwnd):
        return None
    _thread_id, pid = win32process.GetWindowThreadProcessId(hwnd)
    exe_path = get_process_image_path(pid)
    rect = win32gui.GetWindowRect(hwnd)
    return {
        "hwnd": int(hwnd),
        "title": win32gui.GetWindowText(hwnd) or "",
        "class_name": win32gui.GetClassName(hwnd) or "",
        "pid": int(pid),
        "exe_path": exe_path,
        "rect": [int(rect[0]), int(rect[1]), int(rect[2]), int(rect[3])],
    }


def looks_like_wechat_window(window: dict) -> bool:
    exe_name = Path(window.get("exe_path", "")).name.lower()
    class_name = str(window.get("class_name", "")).lower()
    title = str(window.get("title", ""))
    if exe_name in WECHAT_EXECUTABLES:
        return True
    if class_name in WECHAT_WINDOW_CLASSES and (
        "微信" in title or "Weixin" in title or "WeChat" in title
    ):
        return True
    return False


def is_offscreen_window(window: dict) -> bool:
    rect = window.get("rect", [0, 0, 0, 0])
    return rect[0] <= -30000 and rect[1] <= -30000


def get_window_area(window: dict) -> int:
    rect = window.get("rect", [0, 0, 0, 0])
    return max(0, rect[2] - rect[0]) * max(0, rect[3] - rect[1])


def is_viable_main_window(window: dict) -> bool:
    class_name = str(window.get("class_name", "")).lower()
    if class_name not in WECHAT_WINDOW_CLASSES:
        return False
    if is_offscreen_window(window):
        return False
    if bool(win32gui.IsIconic(window["hwnd"])):
        return False
    return get_window_area(window) >= 120_000


def is_restorable_main_window(window: dict) -> bool:
    class_name = str(window.get("class_name", "")).lower()
    return class_name in WECHAT_WINDOW_CLASSES


def score_window(window: dict) -> int:
    score = 0
    exe_name = Path(window.get("exe_path", "")).name.lower()
    class_name = str(window.get("class_name", "")).lower()
    title = str(window.get("title", ""))
    rect = window.get("rect", [0, 0, 0, 0])
    hwnd = window["hwnd"]
    foreground_hwnd = int(win32gui.GetForegroundWindow())
    width = max(0, rect[2] - rect[0])
    height = max(0, rect[3] - rect[1])
    area = width * height
    if bool(win32gui.IsWindowVisible(window["hwnd"])):
        score += 40
    if not bool(win32gui.IsIconic(hwnd)):
        score += 30
    if foreground_hwnd == hwnd:
        score += 30
    if rect[0] <= -30000 and rect[1] <= -30000:
        score -= 80
    if area >= 300_000:
        score += 80
    elif area >= 120_000:
        score += 40
    elif area < 50_000:
        score -= 120
    if exe_name in WECHAT_EXECUTABLES:
        score += 100
    if class_name in WECHAT_WINDOW_CLASSES:
        score += 40
    if title == "微信":
        score += 20
    elif "微信" in title or "Weixin" in title or "WeChat" in title:
        score += 10
    return score


def find_wechat_window():
    matches = [window for window in enum_top_windows() if looks_like_wechat_window(window)]
    if not matches:
        raise RuntimeError("未找到桌面微信主窗口，请先打开并登录 Windows 微信。")
    matches.sort(key=score_window, reverse=True)

    viable_matches = [window for window in matches if is_viable_main_window(window)]
    if viable_matches:
        return viable_matches[0], matches
    restorable_matches = [window for window in matches if is_restorable_main_window(window)]
    if restorable_matches:
        restorable_matches.sort(
            key=lambda window: (
                1 if str(window.get("title", "")) == "微信" else 0,
                1 if str(window.get("class_name", "")).lower() == "chrome_widgetwin_0" else 0,
                1 if bool(win32gui.IsIconic(window["hwnd"])) else 0,
                get_window_area(window),
                score_window(window),
            ),
            reverse=True,
        )
        return restorable_matches[0], matches
    return matches[0], matches


def activate_window(hwnd: int):
    win32gui.ShowWindow(hwnd, SW_RESTORE)
    time.sleep(0.2)
    try:
        win32gui.SetForegroundWindow(hwnd)
    except Exception:
        try:
            pyautogui.press("alt")
            time.sleep(0.05)
            win32gui.SetForegroundWindow(hwnd)
        except Exception:
            rect = win32gui.GetWindowRect(hwnd)
            x = max(rect[0] + 20, 5)
            y = max(rect[1] + 20, 5)
            pyautogui.click(x=x, y=y)
    for _ in range(10):
        rect = win32gui.GetWindowRect(hwnd)
        if not win32gui.IsIconic(hwnd) and rect[0] > -30000 and rect[1] > -30000:
            break
        time.sleep(0.15)


def focus_wechat():
    window, matches = find_wechat_window()
    activate_window(window["hwnd"])
    refreshed = get_window_info(window["hwnd"])
    if refreshed:
        window = refreshed
    else:
        window, matches = find_wechat_window()
    if not is_viable_main_window(window):
        raise RuntimeError("微信主界面当前未正常展开，已停止自动输入，请先把主界面切回前台。")
    return window, matches


def capture_window_image(window: dict) -> Image.Image:
    left, top, right, bottom = win32gui.GetWindowRect(window["hwnd"])
    width = max(1, right - left)
    height = max(1, bottom - top)
    return pyautogui.screenshot(region=(left, top, width, height))


def extract_header_texts(window: dict) -> list[str]:
    image = capture_window_image(window)
    crop_left = max(0, int(image.width * 0.18))
    crop_right = min(image.width, int(image.width * 0.82))
    crop_bottom = min(image.height, max(120, int(image.height * 0.16)))
    header = image.crop((crop_left, 0, crop_right, crop_bottom))
    result, _ = OCR_ENGINE(np.array(header))
    if not result:
        return []
    texts = []
    for item in result:
        text = str(item[1] or "").strip()
        if text:
            texts.append(text)
    return texts


def dump_window_debug_capture(window: dict) -> str:
    image = capture_window_image(window)
    debug_dir = Path(__file__).resolve().parent.parent / "runtime"
    debug_dir.mkdir(parents=True, exist_ok=True)
    debug_path = debug_dir / f"wechat-gui-debug-{int(time.time() * 1000)}.png"
    image.save(debug_path)
    return str(debug_path)


def normalize_chat_text(text: str) -> str:
    return (
        str(text or "")
        .replace(" ", "")
        .replace("·", "")
        .replace("|", "")
        .replace("'", "")
        .replace('"', "")
        .lower()
    )


def verify_chat_title(window: dict, expected_chat_name: str) -> tuple[bool, list[str]]:
    header_texts = extract_header_texts(window)
    expected = normalize_chat_text(expected_chat_name)
    for text in header_texts:
        if expected and expected in normalize_chat_text(text):
            return True, header_texts
    return False, header_texts


def clear_clipboard_text():
    try:
        pyperclip.copy("")
    except Exception:
        pass


def paste_text(text: str):
    pyperclip.copy(text)
    pyautogui.hotkey("ctrl", "v")
    time.sleep(0.2)


def reset_interactive_state():
    pyautogui.press("esc")
    time.sleep(0.12)
    pyautogui.press("esc")
    time.sleep(0.12)


def clear_active_text_field():
    pyautogui.hotkey("ctrl", "a")
    time.sleep(0.08)
    pyautogui.press("backspace")
    time.sleep(0.08)
    pyautogui.hotkey("ctrl", "a")
    time.sleep(0.08)
    pyautogui.press("delete")
    time.sleep(0.12)


def search_chat(chat_name: str):
    reset_interactive_state()
    pyautogui.hotkey("ctrl", "f")
    time.sleep(0.65)
    clear_active_text_field()
    paste_text(chat_name)
    time.sleep(0.55)
    pyautogui.press("enter")
    time.sleep(1.1)
    pyautogui.press("esc")
    time.sleep(0.2)


def send_text_message(text: str, chat_name: str | None, dry_run: bool):
    window, _matches = focus_wechat()
    verified = None
    header_texts = []
    if chat_name:
        search_chat(chat_name)
        window, _matches = focus_wechat()
        verified, header_texts = verify_chat_title(window, chat_name)
        if not verified:
            debug_path = dump_window_debug_capture(window)
            raise RuntimeError(
                f"未能确认已切换到聊天“{chat_name}”。当前顶部识别到：{header_texts or ['<empty>']}。调试截图：{debug_path}"
            )
    if dry_run:
        return {
            "ok": True,
            "window": window,
            "chat_name": chat_name or "",
            "chat_verified": bool(verified) if chat_name else None,
            "header_texts": header_texts,
            "dry_run": True,
        }
    paste_text(text)
    pyautogui.press("enter")
    clear_clipboard_text()
    return {
        "ok": True,
        "window": window,
        "chat_name": chat_name or "",
        "chat_verified": bool(verified) if chat_name else None,
        "header_texts": header_texts,
        "dry_run": False,
    }


def send_file_message(file_paths: list[str], chat_name: str | None, dry_run: bool):
    resolved_paths = [str(Path(path).expanduser().resolve()) for path in file_paths]
    missing = [path for path in resolved_paths if not os.path.exists(path)]
    if missing:
        raise RuntimeError(f"文件不存在：{missing[0]}")

    window, _matches = focus_wechat()
    verified = None
    header_texts = []
    if chat_name:
        search_chat(chat_name)
        window, _matches = focus_wechat()
        verified, header_texts = verify_chat_title(window, chat_name)
        if not verified:
            debug_path = dump_window_debug_capture(window)
            raise RuntimeError(
                f"未能确认已切换到聊天“{chat_name}”。当前顶部识别到：{header_texts or ['<empty>']}。调试截图：{debug_path}"
            )
    if dry_run:
        return {
            "ok": True,
            "window": window,
            "chat_name": chat_name or "",
            "chat_verified": bool(verified) if chat_name else None,
            "header_texts": header_texts,
            "file_paths": resolved_paths,
            "dry_run": True,
        }
    if not copy_files_to_clipboard(resolved_paths):
        raise RuntimeError("复制文件到剪贴板失败。")
    pyautogui.hotkey("ctrl", "v")
    time.sleep(1.8)
    pyautogui.press("enter")
    return {
        "ok": True,
        "window": window,
        "chat_name": chat_name or "",
        "chat_verified": bool(verified) if chat_name else None,
        "header_texts": header_texts,
        "file_paths": resolved_paths,
        "dry_run": False,
    }


def inspect_state():
    selected, matches = find_wechat_window()
    foreground = int(win32gui.GetForegroundWindow())
    return {
        "ok": True,
        "selected": selected,
        "foreground_hwnd": foreground,
        "match_count": len(matches),
        "matches": matches,
    }


def build_parser():
    parser = argparse.ArgumentParser(description="Desktop WeChat GUI helper")
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("inspect", help="Inspect detected WeChat windows")

    focus_parser = subparsers.add_parser("focus", help="Focus desktop WeChat")
    focus_parser.add_argument("--chat", dest="chat_name", help="Optional chat name to search")
    focus_parser.add_argument("--dry-run", action="store_true", help="Only focus/search, do not send")

    text_parser = subparsers.add_parser("send-text", help="Send text to desktop WeChat")
    text_parser.add_argument("--chat", dest="chat_name", help="Optional chat name to search")
    text_parser.add_argument("--text", required=True, help="Text content to send")
    text_parser.add_argument("--dry-run", action="store_true", help="Only focus/search, do not send")

    file_parser = subparsers.add_parser("send-file", help="Send file(s) to desktop WeChat")
    file_parser.add_argument("--chat", dest="chat_name", help="Optional chat name to search")
    file_parser.add_argument("--path", dest="paths", action="append", required=True, help="File path to send")
    file_parser.add_argument("--dry-run", action="store_true", help="Only focus/search, do not send")
    return parser


def handle_focus(chat_name: str | None, dry_run: bool):
    window, matches = focus_wechat()
    verified = None
    header_texts = []
    if chat_name:
        search_chat(chat_name)
        window, matches = focus_wechat()
        verified, header_texts = verify_chat_title(window, chat_name)
        if not verified:
            debug_path = dump_window_debug_capture(window)
            raise RuntimeError(
                f"未能确认已切换到聊天“{chat_name}”。当前顶部识别到：{header_texts or ['<empty>']}。调试截图：{debug_path}"
            )
    return {
        "ok": True,
        "window": window,
        "match_count": len(matches),
        "chat_name": chat_name or "",
        "chat_verified": bool(verified) if chat_name else None,
        "header_texts": header_texts,
        "dry_run": bool(dry_run),
    }


def main():
    pyautogui.FAILSAFE = True
    hide_console_window()
    parser = build_parser()
    args = parser.parse_args()

    try:
        if args.command == "inspect":
            payload = inspect_state()
        elif args.command == "focus":
            payload = handle_focus(args.chat_name, args.dry_run)
        elif args.command == "send-text":
            payload = send_text_message(args.text, args.chat_name, args.dry_run)
        elif args.command == "send-file":
            payload = send_file_message(args.paths, args.chat_name, args.dry_run)
        else:
            raise RuntimeError(f"未知命令：{args.command}")
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        return 1

    print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
