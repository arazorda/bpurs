module Main where

import Safe.Coerce (coerce)
import Types (Age(..), Color(Red, Green), unusedHelper)

-- MissingKindDeclaration:
data PolyProxy a = PolyProxy

-- MissingTypeDeclaration:
noSig x = x

-- UnusedName + ShadowedName:
lintFn :: Int -> Int
lintFn x =
  let
    y = 1
    x = 2
  in
    x

-- Uses Red (so Green triggers UnusedDctorExplicitImport, and unusedHelper triggers UnusedExplicitImport)
useColor :: Color -> Int
useColor Red = 1
useColor _ = 0

-- Coercion-only constructor import: Age(..) MUST NOT be flagged unused!
unAge :: Age -> Int
unAge = coerce
