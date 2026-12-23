module Main where

-- Unicode 17.0.0 Ll identStart: U+A7CF (LATIN SMALL LETTER PHARYNGEAL VOICED FRICATIVE)
-- and U+16EBB (BERIA ERFE SMALL LETTER ARKAB)
-- Unicode 17.0.0 Lo identTail: U+11DB0 (TOLONG SIKI LETTER I), U+10940 (SIDETIC LETTER N01), U+1E6C0 (TAI YO LETTER LOW KO)
꟏_𑶰 :: Int
꟏_𑶰 = 1

𖺻_𐥀_𞛀 :: Int
𖺻_𐥀_𞛀 = 2

-- Deliberate UnusedName warning AFTER multi-byte UTF-8 and non-BMP emoji (`😀` = 1 Unicode col, NOT 2 UTF-16 or 4 UTF-8 bytes)
-- Verifies exact 1-indexed Unicode code-point columns (`CST/Positions.hs`)
keep :: forall a b. a -> b -> b
keep _ y = y

emojiColProbe :: String
emojiColProbe = keep "😀😀éλ꟏𖺻" (let unusedAfterEmoji = 1 in "ok")
