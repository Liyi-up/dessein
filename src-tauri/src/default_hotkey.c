#include <Carbon/Carbon.h>
#include <pthread.h>
#include <stdbool.h>

static EventHotKeyRef slots[3];
static EventHandlerRef handler;
static void (*summon)(void);

static bool system_reserved(UInt32 modifiers) {
    CFArrayRef keys = NULL;
    if (CopySymbolicHotKeys(&keys) != noErr || !keys) return true;
    bool reserved = false;
    for (CFIndex index = 0; index < CFArrayGetCount(keys) && !reserved; ++index) {
        CFDictionaryRef entry = CFArrayGetValueAtIndex(keys, index);
        if (CFDictionaryGetValue(entry, kHISymbolicHotKeyEnabled) != kCFBooleanTrue) continue;
        CFNumberRef code = CFDictionaryGetValue(entry, kHISymbolicHotKeyCode);
        CFNumberRef flags = CFDictionaryGetValue(entry, kHISymbolicHotKeyModifiers);
        SInt32 key, mask;
        reserved = code && flags && CFNumberGetValue(code, kCFNumberSInt32Type, &key)
            && CFNumberGetValue(flags, kCFNumberSInt32Type, &mask)
            && key == kVK_ANSI_P && (UInt32)mask == modifiers;
    }
    CFRelease(keys);
    return reserved;
}

static OSStatus pressed(EventHandlerCallRef next, EventRef event, void *context) {
    (void)next;
    (void)context;
    EventHotKeyID key = {0};
    if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(key), NULL, &key) != noErr
        || key.signature != 'Dssn' || key.id >= 3 || !slots[key.id]) return eventNotHandledErr;
    summon();
    return noErr;
}

bool dessein_register_default(UInt32 slot, bool command, bool option, bool shift, void (*callback)(void)) {
    if (!pthread_main_np() || slot >= 3 || slots[slot]) return false;
    UInt32 modifiers = controlKey | (command ? cmdKey : 0) | (option ? optionKey : 0) | (shift ? shiftKey : 0);
    if (system_reserved(modifiers)) return false;
    EventTargetRef target = GetApplicationEventTarget();
    EventTypeSpec press = { kEventClassKeyboard, kEventHotKeyPressed };
    if (!handler && InstallEventHandler(target, pressed, 1, &press, NULL, &handler) != noErr) return false;
    EventHotKeyID key = { 'Dssn', slot };
    EventHotKeyRef registered = NULL;
    if (RegisterEventHotKey(kVK_ANSI_P, modifiers, key, target, kEventHotKeyExclusive, &registered) != noErr) return false;
    slots[slot] = registered;
    summon = callback;
    return true;
}

bool dessein_unregister_default(UInt32 slot) {
    if (!pthread_main_np() || slot >= 3 || !slots[slot] || UnregisterEventHotKey(slots[slot]) != noErr) return false;
    slots[slot] = NULL;
    return true;
}
