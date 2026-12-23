module Main where

foreign import unsafeCoerce :: forall a b. a -> b
foreign import eqInt :: Int -> Int -> Boolean

unsafePartial :: forall a. (Partial => a) -> a
unsafePartial = unsafeCoerce (\f -> f 0)

data Color = Red | Green | Blue

-- Redundant pattern triggers OverlappingPattern warning
redundant :: Color -> Int
redundant Red = 1
redundant Green = 2
redundant Blue = 3
redundant Red = 4

-- Guards + Partial constraint
guardedPartial :: Partial => Int -> Int
guardedPartial x | eqInt x 0 = 100
guardedPartial x | eqInt x 1 = 200

call0 :: Int
call0 = unsafePartial (guardedPartial 0)

call1 :: Int
call1 = unsafePartial (guardedPartial 1)

callAny :: Int -> Int
callAny n = unsafePartial (guardedPartial n)
