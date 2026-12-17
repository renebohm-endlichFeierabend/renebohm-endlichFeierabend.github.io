// Bewertungen aus den Moodle-Kursen anzeigen (Daten: assets/bewertungen.json, erzeugt von server/bewertungen.py).
// Startseite: Abschnitt #bewertungen nur, wenn es mindestens eine Bewertung gibt. /kurse/: Zeile auf der Kurskarte erst ab
// min_kurs Bewertungen dieses Kurses. Ohne Daten oder bei Fehlern bleibt alles ausgeblendet.
(function(){
  const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const komma=x=>String(x).replace('.',',');
  const sterne=m=>'★★★★★'.slice(0,Math.round(m))+'☆☆☆☆☆'.slice(0,5-Math.round(m));
  const datum=s=>{const t=String(s||'').split('-');return t.length===3?`${t[2]}.${t[1]}.${t[0]}`:'';};
  const pfad=(document.currentScript&&document.currentScript.src)||'/assets/bewertungen.js';
  fetch(pfad.replace(/bewertungen\.js.*$/,'bewertungen.json'),{cache:'no-cache'}).then(r=>r.ok?r.json():Promise.reject()).then(d=>{
    if(!d||!(d.bewertungen>0)) return;
    const sec=document.getElementById('bewertungen');
    if(sec){
      const n=d.bewertungen, v=d.verteilung||{};
      const zeilen=[5,4,3,2,1].map(s=>{const k=+v[s]||0;return `<div><span>${s} ★</span><i><b style="width:${Math.round(100*k/n)}%"></b></i><span>${k}</span></div>`;}).join('');
      const stimmen=(d.stimmen||[]).map(s=>`<figure class="bw-stimme"><blockquote>„${esc(s.satz)}“</blockquote>
        <figcaption>${s.angaben?esc(s.angaben)+' · ':''}Kurs ${esc(s.kurs)}</figcaption></figure>`).join('');
      sec.querySelector('[data-bw]').innerHTML=`<div class="bw-band">
        <div><div class="bw-note">${komma(d.mittel)} <small>von 5</small></div>
          <div class="bw-sterne" aria-hidden="true">${sterne(d.mittel)}</div>
          <div class="bw-anzahl">${n} ${n===1?'Bewertung':'Bewertungen'} aus ${d.kurse_mit_bewertung} ${d.kurse_mit_bewertung===1?'Kurs':'Kursen'}</div>
          <div class="bw-vert" aria-label="Verteilung der Sterne">${zeilen}</div></div>
        <div>${stimmen?`<div class="bw-stimmen">${stimmen}</div>`:''}
          <p class="bw-echt" id="bewertungen-pruefen"><strong>So prüfen wir die Bewertungen:</strong> Bewerten kann nur, wer mit einem
          eigenen Konto in einen unserer Moodle-Kurse eingeschrieben ist, und zwar einmal je Kurs. Die Gesamtnote zählt alle
          abgegebenen Sterne aus allen Kursen, ohne Auswahl. Sätze zeigen wir nur, wenn die Person sie selbst zur Veröffentlichung
          freigegeben hat, wörtlich und ungekürzt. Stand: ${esc(datum(d.stand))}.</p></div></div>`;
      sec.hidden=false;
    }
    const karten=()=>{
      for(const [key,p] of Object.entries(d.je_produkt||{})){
        const el=document.getElementById(key);
        if(!el||el.querySelector('.bw-zeile')||!(p.bewertungen>=(d.min_kurs||5))||p.mittel==null) continue;
        const z=document.createElement('div'); z.className='bw-zeile';
        z.innerHTML=`<span class="bw-st" aria-hidden="true">${sterne(p.mittel)}</span><b>${komma(p.mittel)}</b> von 5 · ${p.bewertungen} Bewertungen · <a href="/#bewertungen-pruefen">Wie wir prüfen</a>`;
        const h=el.querySelector('h3'); if(h) h.after(z);
      }
    };
    karten();
    const liste=document.getElementById('kaufbar');
    if(liste) new MutationObserver(karten).observe(liste,{childList:true});
  }).catch(()=>{});
})();
