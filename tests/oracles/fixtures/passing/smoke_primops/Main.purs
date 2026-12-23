module Main where

foreign import data Effect :: Type -> Type
foreign import data Unit :: Type

foreign import log :: String -> Effect Unit
foreign import seq :: forall a b. Effect a -> Effect b -> Effect b
foreign import showInt :: Int -> String
foreign import showNum :: Number -> String
foreign import appendStr :: String -> String -> String
foreign import intMul :: Int -> Int -> Int
foreign import intAdd :: Int -> Int -> Int
foreign import intSub :: Int -> Int -> Int
foreign import intEq :: Int -> Int -> Boolean
foreign import zshrRaw :: Int -> Int -> Number
foreign import negZeroVal :: Number

negate :: Int -> Int
negate n = intSub 0 n

sumDown :: Int -> Int -> Int
sumDown n acc = case intEq n 0 of
  true -> acc
  false -> sumDown (intSub n 1) (intAdd acc n)

isMinInt :: Int -> String
isMinInt n = case n of
  -2147483648 -> "minIntMatched"
  _ -> "other"

main :: Effect Unit
main =
  let
    overflowMul = intMul 2147483647 2147483647
    minInt = intSub (-2147483647) 1
    total = sumDown 100 0
    negZero = negZeroVal
    unicodeStr = "λ-😀-é"
    shifted = zshrRaw (-8) 0
  in
    seq (log (appendStr "mul=" (showInt overflowMul)))
      ( seq (log (appendStr "minInt=" (appendStr (showInt minInt) (appendStr ":" (isMinInt minInt)))))
          ( seq (log (appendStr "sum100=" (showInt total)))
              ( seq (log (appendStr "negZero=" (showNum negZero)))
                  ( seq (log (appendStr "unicode=" unicodeStr))
                      (log (appendStr "zshrRaw=" (showNum shifted)))
                  )
              )
          )
      )
