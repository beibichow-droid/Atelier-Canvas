let ownedSpeech: SpeechSynthesisUtterance | null = null;
export function stopDesktopPetSpeech() {
    if (!ownedSpeech || typeof window === 'undefined') return;
    window.speechSynthesis?.cancel();
    ownedSpeech = null;
}
export function speakDesktopPet(text: string) {
    if (typeof window === 'undefined' || !window.speechSynthesis || !text.trim()) return;
    stopDesktopPetSpeech();
    window.speechSynthesis.getVoices();
    window.speechSynthesis.resume();
    const speech = new SpeechSynthesisUtterance(text.replace(/https?:\/\/\S+|[*#`]/g, '').slice(0, 1200));
    speech.lang = 'zh-CN';
    speech.onend = speech.onerror = () => { if (ownedSpeech === speech) ownedSpeech = null; };
    ownedSpeech = speech;
    window.speechSynthesis.speak(speech);
}
