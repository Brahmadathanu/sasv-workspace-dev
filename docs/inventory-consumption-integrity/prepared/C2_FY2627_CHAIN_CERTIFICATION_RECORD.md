# C2 FY2026-27 chain-parity certification (54 rows, applied in Receipt 51)

Rule (population analysis, Receipt 51): an item whose FY26-27 Tally Stock Summary opening is blank is certified only where an independent certified
FY25-26 closing of exactly 0 corroborates the blank opening, the canonical inward/outward equal the Summary, held lines are 0, and opening + in - out = closing.
Rows were inserted into `public.inv_c2_certified_closing` with evidence beginning `CHAIN_PARITY`; the database re-proved the arithmetic at insert.
Payload (`summary_row:inventory_item_id:closing`, 54 rows, 23 zero-activity zero-closing):

`124:32:0.6;133:39:0;144:43:0;143:44:0;186:62:32.091;343:100:0;424:112:0;481:163:40300;600:209:44.59;630:227:0;646:235:0;692:256:5;946:303:0;1056:344:2.84;1080:353:44.713;1175:405:148.32;1247:430:1.7;1250:433:0;1381:499:4.6;2479:624:9;2604:671:18.2;3819:737:48;2850:778:0.725;2973:824:0.82;3680:853:0;3931:926:56.35;3958:935:0;4108:992:0;4117:998:10;4118:999:0;4133:1013:41.7;4146:1019:0;56:1249:0;509:1258:0;61:1307:7403;98:1323:0;43:1351:0;510:1403:0;108:1410:0;401:1462:151274;3807:1469:0;1549:1607:6898;1628:1700:0;1616:1899:0;2104:1933:0;1488:2063:1300;1825:2122:5040;2036:2172:0;1890:2173:0;1822:2207:2680;2391:2671:0;2392:2672:0;2501:2714:22.832;59:2724:7799`

Reversal (never executed; withholds those items again): `DELETE FROM public.inv_c2_certified_closing WHERE evidence LIKE 'CHAIN_PARITY%';`
