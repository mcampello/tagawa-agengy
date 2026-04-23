/* global React */
function AboutStripe() {
  return (
    <section style={{
      background:'var(--tg-ink)', color:'var(--tg-cream)',
      padding:'clamp(80px,10vw,140px) clamp(20px,4vw,48px)',
      position:'relative', overflow:'hidden',
    }}>
      {/* Decorative kanji */}
      <div style={{
        position:'absolute', right:'4vw', top:'50%', transform:'translateY(-50%)',
        fontFamily:'var(--font-jp)', fontSize:'min(420px, 40vw)',
        color:'var(--tg-red)', opacity:0.14, lineHeight:1, userSelect:'none',
        pointerEvents:'none',
      }}>田</div>

      <div style={{maxWidth:1280, margin:'0 auto', position:'relative'}}>
        <div style={{
          fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
          letterSpacing:'0.22em', textTransform:'uppercase',
          color:'var(--tg-red-soft)', marginBottom:28,
        }}>A Tagawa</div>
        <p style={{
          fontFamily:'var(--font-serif)', fontStyle:'italic',
          fontSize:'clamp(26px,3.5vw,46px)', lineHeight:1.25,
          fontWeight:400, maxWidth:'22ch', margin:0, color:'var(--tg-cream)',
        }}>
          Somos uma agência pequena por escolha. O trabalho pede
          <span style={{color:'var(--tg-red-soft)'}}> atenção, </span>
          não escala.
        </p>
        <div style={{
          marginTop:56, display:'grid',
          gridTemplateColumns:'repeat(3, 1fr)',
          gap:'clamp(24px,4vw,56px)',
          maxWidth:720,
        }}>
          {[
            ['30', 'anos de estúdio'],
            ['1', 'cliente por vez'],
            ['23', 'marcas, hoje'],
          ].map(([n,l]) => (
            <div key={l}>
              <div style={{
                fontFamily:'var(--font-serif)', fontSize:56, fontWeight:400,
                color:'var(--tg-cream)', lineHeight:1,
              }}>{n}</div>
              <div style={{
                fontFamily:'var(--font-sans)', fontSize:12, fontWeight:500,
                letterSpacing:'0.18em', textTransform:'uppercase',
                color:'var(--tg-ink-faint)', marginTop:10,
              }}>{l}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

window.AboutStripe = AboutStripe;
