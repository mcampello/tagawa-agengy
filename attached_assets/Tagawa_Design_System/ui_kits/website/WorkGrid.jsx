/* global React */
const TG_CASES = [
  { id:1, tag:'Rebranding', year:'2024', title:'A voz serena de uma marca centenária.',
    client:'Editora Kawa', color:'#2A2320', fg:'#F4EBDD' },
  { id:2, tag:'Editorial',   year:'2024', title:'Um catálogo que cabe na palma da mão.',
    client:'Galeria Yūgen', color:'#B4161B', fg:'#F4EBDD' },
  { id:3, tag:'Campanha',    year:'2023', title:'Silêncio como argumento de venda.',
    client:'Mori Móveis',  color:'#E8DAC4', fg:'#1A1512' },
  { id:4, tag:'Identidade', year:'2023', title:'Um restaurante sem cardápio.',
    client:'Koishi',       color:'#1A1512', fg:'#F4EBDD' },
];

function WorkGrid() {
  return (
    <section style={{
      padding:'clamp(60px,8vw,100px) clamp(20px,4vw,48px)',
      maxWidth:1280, margin:'0 auto',
    }}>
      <header style={{
        display:'flex', alignItems:'baseline', justifyContent:'space-between',
        marginBottom:48, borderBottom:'1px solid var(--stroke-1)', paddingBottom:20,
      }}>
        <h2 style={{
          fontFamily:'var(--font-serif)', fontSize:'clamp(28px,3.5vw,44px)',
          fontWeight:500, letterSpacing:'-0.01em', margin:0, color:'var(--fg-1)',
        }}>Trabalhos selecionados</h2>
        <span style={{
          fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
          letterSpacing:'0.2em', textTransform:'uppercase', color:'var(--fg-3)',
        }}>quatro de vinte e três</span>
      </header>
      <div style={{
        display:'grid', gridTemplateColumns:'repeat(2, 1fr)',
        gap:'clamp(16px,3vw,32px)',
      }}>
        {TG_CASES.map(c => (
          <article key={c.id} style={{
            background:c.color, color:c.fg, borderRadius:6,
            padding:'32px 28px 28px', minHeight:260,
            display:'flex', flexDirection:'column', justifyContent:'space-between',
            boxShadow:'0 6px 18px -8px rgba(26,21,18,0.18)',
            cursor:'pointer',
          }}>
            <div style={{
              display:'flex', gap:12,
              fontFamily:'var(--font-sans)', fontSize:10, fontWeight:500,
              letterSpacing:'0.22em', textTransform:'uppercase',
              opacity:0.75,
            }}>
              <span>{c.tag}</span><span>·</span><span>{c.year}</span>
            </div>
            <div>
              <h3 style={{
                fontFamily:'var(--font-serif)', fontWeight:500,
                fontSize:'clamp(22px,2.2vw,30px)', lineHeight:1.15,
                margin:'0 0 16px', letterSpacing:'-0.005em',
              }}>{c.title}</h3>
              <div style={{
                fontFamily:'var(--font-sans)', fontSize:13, opacity:0.75,
                display:'flex', justifyContent:'space-between', alignItems:'center',
              }}>
                <span>{c.client}</span>
                <span style={{fontFamily:'var(--font-serif)', fontStyle:'italic', fontSize:14}}>ler caso →</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

window.WorkGrid = WorkGrid;
