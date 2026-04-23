/* global React */
function Footer() {
  const cols = [
    { title:'Trabalho',   items:['Branding','Editorial','Campanha','Digital'] },
    { title:'Estúdio',    items:['A Tagawa','Processo','Clientes','Prêmios'] },
    { title:'Contato',    items:['ola@tagawa.com.br','+55 11 3000-0000','São Paulo · SP'] },
  ];
  return (
    <footer style={{
      background:'var(--tg-ink)', color:'var(--tg-cream)',
      padding:'clamp(60px,7vw,100px) clamp(20px,4vw,48px) 32px',
    }}>
      <div style={{maxWidth:1280, margin:'0 auto'}}>
        <div style={{
          display:'grid', gridTemplateColumns:'2fr 1fr 1fr 1fr',
          gap:'clamp(24px,4vw,56px)', alignItems:'flex-start',
          paddingBottom:56, borderBottom:'1px solid rgba(244,235,221,0.12)',
        }}>
          <div>
            <img src="../../assets/logo-tagawa-white.svg" alt="Tagawa" style={{height:26, width:'auto'}}/>
            <p style={{
              marginTop:24, maxWidth:'34ch',
              fontFamily:'var(--font-serif)', fontStyle:'italic',
              fontSize:17, lineHeight:1.55, color:'var(--tg-cream)',
            }}>
              Um estúdio de marca em São Paulo, com trinta anos de ofício
              e a teimosia de um cliente por vez.
            </p>
          </div>
          {cols.map(c => (
            <div key={c.title}>
              <div style={{
                fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
                letterSpacing:'0.2em', textTransform:'uppercase',
                color:'var(--tg-red-soft)', marginBottom:18,
              }}>{c.title}</div>
              <ul style={{listStyle:'none', padding:0, margin:0, display:'flex', flexDirection:'column', gap:10}}>
                {c.items.map(it => (
                  <li key={it} style={{
                    fontFamily:'var(--font-sans)', fontSize:14, color:'var(--tg-cream)',
                  }}>{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div style={{
          marginTop:32, display:'flex', justifyContent:'space-between', alignItems:'center',
          fontFamily:'var(--font-sans)', fontSize:12, color:'var(--tg-ink-faint)',
          letterSpacing:'0.04em',
        }}>
          <span>© 1994–2025 Tagawa Comunicação Ltda.</span>
          <span style={{fontFamily:'var(--font-jp)', fontSize:18, color:'var(--tg-red-soft)'}}>田川</span>
        </div>
      </div>
    </footer>
  );
}

window.Footer = Footer;
