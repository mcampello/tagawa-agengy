/* global React */
function Hero({ onCTA }) {
  return (
    <section style={{
      padding: 'clamp(60px,10vw,140px) clamp(20px,4vw,48px) clamp(60px,8vw,100px)',
      maxWidth: 1280, margin: '0 auto',
      display: 'grid',
      gridTemplateColumns: '7fr 5fr',
      gap: 'clamp(24px,5vw,80px)',
      alignItems: 'end',
    }}>
      <div>
        <div style={{
          fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
          letterSpacing:'0.22em', textTransform:'uppercase',
          color:'var(--fg-3)', marginBottom:28,
        }}>
          Agência · São Paulo · desde 1994
        </div>
        <h1 style={{
          fontFamily:'var(--font-serif)',
          fontSize:'clamp(44px, 7vw, 92px)',
          fontWeight:400, lineHeight:1.02, letterSpacing:'-0.01em',
          color:'var(--fg-1)', margin:0,
        }}>
          Pensamos<br/>
          antes<br/>
          <em style={{color:'var(--tg-red)', fontWeight:400}}>de falar.</em>
        </h1>
        <div style={{display:'flex', gap:20, alignItems:'center', marginTop:44}}>
          <button onClick={onCTA} style={{
            background:'var(--tg-red)', color:'var(--tg-cream-soft)',
            fontFamily:'var(--font-sans)', fontWeight:500, fontSize:14,
            border:0, borderRadius:6, padding:'14px 28px', cursor:'pointer',
            letterSpacing:'0.02em',
          }}>Iniciar uma conversa</button>
          <a style={{
            fontFamily:'var(--font-sans)', fontSize:13, fontWeight:500,
            color:'var(--fg-2)', textDecoration:'underline',
            textUnderlineOffset:4, cursor:'pointer',
          }}>ver trabalhos recentes</a>
        </div>
      </div>
      <aside style={{
        fontFamily:'var(--font-serif)', fontStyle:'italic',
        fontSize:'clamp(16px,1.5vw,20px)', lineHeight:1.55,
        color:'var(--fg-2)', maxWidth:'36ch',
        borderLeft:'1px solid var(--stroke-1)',
        paddingLeft:24,
      }}>
        Um estúdio de marca e comunicação. Trabalhamos com um cliente por vez,
        o tempo necessário para entender o negócio, a audiência e as
        contradições — e só então começar a desenhar.
      </aside>
    </section>
  );
}

window.Hero = Hero;
